import { Chess } from 'chessops/chess';
import { opposite } from 'chessops/util';
import { loadOpeningBook, type Continuation } from '#lib/chess/openings.ts';
import { fromPgn } from '#lib/chess/pgn.ts';
import {
	START_FEN,
	epdOf,
	fenOf,
	isCheck,
	legalMoves,
	play,
	positionOf,
	replay,
	turnOf
} from '#lib/chess/position.ts';
import type { Color, Fen, Score, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import { featuresOf, naturalReply, type MoveFeatures } from './features.ts';
import type { BotMove, ChooseMoveArgs } from './index.ts';
import { openingScore } from './principles.ts';
import { LEAN_FLOOR, styleOf, type Style } from './styles.ts';
import type { Maia } from '#lib/maia/index.ts';

/** A score as a bot weighs it: log-compressed pawns, with mates beyond every pawn count. */
export function valueFor(score: Score, side: Color): number {
	if (score.kind === 'mate') return (score.winner === side ? 1 : -1) * (5 - 0.02 * score.moves);
	const pawns = (side === 'white' ? score.cp : -score.cp) / 100;
	return Math.sign(pawns) * Math.log1p(Math.abs(pawns));
}

interface Candidate {
	readonly uci: Uci;
	readonly value: number;
	readonly mates: boolean;
	/** The engine's best reply, when the search saw one. */
	readonly reply?: Uci;
}

/** Candidates the trap search probes per move, and the nodes it spends on each. */
export const TRAP_PROBES = 3;
export const TRAP_NODES = 2_000;
/** A probed move may sit this far below the best candidate. */
const TRAP_SLACK = 0.5;
/** How much the natural reply must lose, in value, for a move to count as a trap. */
export const TRAP_GAIN = 0.5;
/** Value below which a bot counts itself clearly lost: about two and a half pawns down. */
const SWINDLE_AT = -Math.log1p(2.5);
/** Value above which a bot counts itself ahead for its trade lean: about half a pawn up. */
const AHEAD_AT = Math.log1p(0.5);
/** The most value a sacrifice lean can forgive. */
const SACRIFICE_CAP = 1;
/** The last full move in which a gambit lean applies. */
const GAMBIT_MOVES = 15;

/** The bounds of a bot's apparent thinking time per move. */
export const MIN_THINK_MS = 100;
export const MAX_THINK_MS = 5_000;

export async function chooseMove(args: ChooseMoveArgs): Promise<BotMove> {
	return chooseWithStyle(args, styleOf(args.bot.id));
}

/** Picks a move as a bot with the given style would. */
export async function chooseWithStyle(args: ChooseMoveArgs, style: Style): Promise<BotMove> {
	const { fen, history, random, clockMs } = args;
	const moves = legalMoves(fen);
	const think = (kind: Pace, candidates: readonly Candidate[] = []) =>
		thinkTime(style, kind, candidates, clockMs, random());
	if (moves.length === 1) return { uci: moves[0]!, delayMs: think('forced') };

	if (history.length < style.bookPlies) {
		const book = (await loadOpeningBook()).continuations(fen);
		if (book.length) return { uci: await bookMove(args, style, book), delayMs: think('book') };
	}

	if (style.maia && args.maia) {
		try {
			return await maiaMove(args, style, style.maia, args.maia, think);
		} catch (error) {
			// A Maia that failed to load leaves the bot the engine's lines.
			if (args.signal?.aborted) throw error;
			console.error(error);
		}
	}

	if (style.search.kind === 'full') {
		const ms = clockMs === null ? 1000 : clamp(clockMs / 50, 100, 1000);
		const result = await args.engine.search(
			{ fen, limit: { kind: 'movetime', ms } },
			{ signal: args.signal }
		);
		return { uci: result.lines[0]?.pv[0] ?? moves[0]!, delayMs: think('think') };
	}

	const blind = random() < style.missMate;
	const mateInOne = moves.find((uci) => positionOf(play(fen, uci)).isCheckmate());
	if (mateInOne && !blind) return { uci: mateInOne, delayMs: think('think') };

	if (random() < style.random) {
		const principled = moves.map((uci) => ({ uci, utility: principle(fen, uci, style) }));
		return { uci: sample(principled, 1, random()), delayMs: think('think') };
	}

	const hoping = random() < style.hope;
	const judged = hoping
		? await hopeCandidates(args.engine, fen, moves, args.signal)
		: await searchCandidates(args.engine, fen, style, args.signal);
	const seen = blind ? overlookMates(judged) : judged;
	const best = Math.max(...seen.map((c) => c.value));
	const trapLean = style.lean.trap + (best < SWINDLE_AT ? style.lean.swindle : 0);
	const traps =
		trapLean > 0 && !hoping
			? await trapsAmong(args.engine, fen, seen, best, args.signal)
			: new Map<Uci, number>();
	const uci = sample(utilities(fen, seen, style, traps), style.temperature, random());
	return { uci, delayMs: think('think', judged) };
}

async function searchCandidates(
	engine: Engine,
	fen: Fen,
	style: Style,
	signal: AbortSignal | undefined
): Promise<Candidate[]> {
	const side = turnOf(fen);
	const nodes = style.search.kind === 'nodes' ? style.search.nodes : 0;
	const result = await engine.search(
		{ fen, limit: { kind: 'nodes', nodes }, multiPv: style.candidates },
		{ signal }
	);
	return result.lines.map((line) => ({
		uci: line.pv[0]!,
		value: valueFor(line.score, side),
		mates: line.score.kind === 'mate' && line.score.winner === side,
		reply: line.pv[1]
	}));
}

/**
 * The traps among the best few candidates, with how much the natural reply to each loses. A
 * move is a trap when the reply a person would reach for first, the biggest capture, is not
 * the engine's reply and a short search after it finds the opponent worse off.
 */
async function trapsAmong(
	engine: Engine,
	fen: Fen,
	candidates: readonly Candidate[],
	best: number,
	signal: AbortSignal | undefined
): Promise<Map<Uci, number>> {
	const probed = candidates
		.filter((c) => c.value >= best - TRAP_SLACK && !c.mates)
		.sort((a, b) => b.value - a.value)
		.slice(0, TRAP_PROBES);
	const traps = new Map<Uci, number>();
	for (const c of probed) {
		const gain = await trapGain(engine, fen, c.uci, c.value, c.reply, signal);
		if (gain >= TRAP_GAIN) traps.set(c.uci, gain);
	}
	return traps;
}

/**
 * How much better off the mover is, in value, when the opponent answers `uci` with its natural
 * reply instead of the engine's `reply`. 0 when the natural reply is the engine's, or there is
 * none. Costs one search of TRAP_NODES.
 */
export async function trapGain(
	engine: Engine,
	fen: Fen,
	uci: Uci,
	value: number,
	reply: Uci | undefined,
	signal?: AbortSignal
): Promise<number> {
	const side = turnOf(fen);
	const after = play(fen, uci);
	const natural = naturalReply(after);
	if (!natural || natural === reply) return 0;
	const result = await engine.search(
		{ fen: play(after, natural), limit: { kind: 'nodes', nodes: TRAP_NODES } },
		{ signal }
	);
	return Math.max(0, valueFor(result.score, side) - value);
}

async function hopeCandidates(
	engine: Engine,
	fen: Fen,
	moves: readonly Uci[],
	signal: AbortSignal | undefined
): Promise<Candidate[]> {
	const side = turnOf(fen);
	const judged: { uci: Uci; value: number | undefined }[] = [];
	for (const uci of moves) {
		const again = passed(play(fen, uci));
		if (!again) {
			judged.push({ uci, value: undefined });
			continue;
		}
		const result = await engine.search(
			{ fen: again, limit: { kind: 'depth', depth: 1 } },
			{ signal }
		);
		judged.push({ uci, value: valueFor(result.score, side) });
	}
	const best = Math.max(...judged.map((j) => j.value ?? -Infinity));
	return judged.map(({ uci, value }) => ({
		uci,
		value: value ?? (Number.isFinite(best) ? best : 0),
		mates: false
	}));
}

function passed(fen: Fen): Fen | undefined {
	if (isCheck(fen)) return undefined;
	const setup = positionOf(fen).toSetup();
	const pos = Chess.fromSetup({ ...setup, turn: opposite(setup.turn), epSquare: undefined });
	return pos.isOk ? fenOf(pos.value) : undefined;
}

function overlookMates(candidates: readonly Candidate[]): Candidate[] {
	const ordinary = candidates.filter((c) => !c.mates).map((c) => c.value);
	if (!ordinary.length) return [...candidates];
	const best = Math.max(...ordinary);
	return candidates.map((c) => (c.mates ? { ...c, value: best } : c));
}

/**
 * Each candidate's value plus the bot's pulls and leans: the softmax samples from these. Leans
 * are log-odds, scaled by the temperature floored at LEAN_FLOOR.
 */
function utilities(
	fen: Fen,
	candidates: readonly Candidate[],
	style: Style,
	traps: ReadonlyMap<Uci, number>
) {
	const best = Math.max(...candidates.map((c) => c.value));
	const scale = Math.max(style.temperature, LEAN_FLOOR);
	return candidates.map(({ uci, value }) => {
		const f = featuresOf(fen, uci);
		const pull =
			(f.capture ? style.pull.capture : 0) +
			(f.check ? style.pull.check : 0) +
			(f.pawn ? style.pull.pawn : 0);
		const odds = leanOdds(fen, f, style, best, traps.get(uci) ?? 0);
		const forgiven = f.sacrifice ? style.lean.sacrifice * Math.min(best - value, SACRIFICE_CAP) : 0;
		return {
			uci,
			utility:
				value + pull + forgiven + scale * odds + style.temperature * principle(fen, uci, style)
		};
	});
}

/**
 * The log-odds a move gains from the bot's leanings, given the best candidate's value and how
 * much the move's natural reply loses.
 */
function leanOdds(fen: Fen, f: MoveFeatures, style: Style, best: number, trapGain: number): number {
	const { lean } = style;
	const lost = best < SWINDLE_AT;
	const trade =
		lean.trade * (best > AHEAD_AT && lean.trade > 0 ? 1.5 : 1) - (lost ? lean.swindle : 0);
	const trap = lean.trap + (lost ? lean.swindle : 0);
	const opening = positionOf(fen).fullmoves <= GAMBIT_MOVES;
	return (
		(f.kingZone ? lean.king : 0) +
		(f.trade ? trade : 0) +
		lean.greed * f.net +
		(f.castle ? lean.castle : f.readiesCastle ? lean.castle / 2 : 0) +
		(f.threat ? lean.threat : 0) +
		(f.odd ? lean.odd : 0) +
		(opening && f.pawn && f.net === -1 ? lean.gambit : 0) +
		trap * Math.min(trapGain, 1)
	);
}

/** How many of Maia's likeliest moves a bot weighs, and the least probability it keeps. */
const MAIA_CANDIDATES = 12;
const MAIA_FLOOR = 0.002;
/**
 * The share of its leanings a bot applies to Maia's probabilities. Maia's log-probabilities
 * spread over a few units, so the leanings, tuned as log-odds among engine lines within a
 * temperature of each other, would otherwise swamp the human choice.
 */
const MAIA_LEAN = 1;
/** How many of Maia's likeliest moves the engine rates, so the bot knows where it stands. */
const MAIA_RATED = 6;
/** The log-odds a sacrifice lean of 1 adds on Maia's probabilities. */
const SACRIFICE_ODDS = 2;

/**
 * Picks the move as Maia predicts a player of the bot's rating would, reweighted by the bot's
 * leanings and, for a guided bot, the engine's values. One engine search rates Maia's six
 * likeliest moves, at TRAP_NODES or a guided bot's node budget; it tells the bot whether it is
 * ahead or lost, and a bot that sets traps then probes the best three as the trap search does.
 */
async function maiaMove(
	args: ChooseMoveArgs,
	style: Style,
	human: NonNullable<Style['maia']>,
	maia: Maia,
	think: (kind: Pace, candidates?: readonly Candidate[]) => number
): Promise<BotMove> {
	const { fen } = args;
	const positions = args.positions?.at(-1) === fen ? args.positions : [fen];
	const { moves } = await maia.predict(positions, human.elo, human.elo);
	const kept = moves.filter(([, p], i) => i === 0 || (i < MAIA_CANDIDATES && p >= MAIA_FLOOR));
	const guided = human.guide > 0;
	const nodes = guided && style.search.kind === 'nodes' ? style.search.nodes : TRAP_NODES;
	const rated = await rate(args, kept.slice(0, MAIA_RATED), Math.max(TRAP_NODES, nodes));
	const best = Math.max(...rated.map((c) => c.value));
	const trapLean = style.lean.trap + (best < SWINDLE_AT ? style.lean.swindle : 0);
	const traps =
		trapLean > 0
			? await trapsAmong(args.engine, fen, rated, best, args.signal)
			: new Map<Uci, number>();
	const values = new Map(rated.map((c) => [c.uci, c.value]));
	// A guided bot weighs only the moves the engine rated.
	const options = kept.flatMap(([uci, p]) => {
		const value = values.get(uci);
		if (guided && value === undefined) return [];
		const f = featuresOf(fen, uci);
		const lean =
			leanOdds(fen, f, style, best, traps.get(uci) ?? 0) +
			(f.sacrifice ? SACRIFICE_ODDS * style.lean.sacrifice : 0);
		const engine = guided ? human.guide * value! : 0;
		return [{ uci, utility: (Math.log(p) + MAIA_LEAN * lean) / human.temperature + engine }];
	});
	const uci = sample(options, 1, args.random());
	const candidates = kept.map(([uci, p]) => ({ uci, value: Math.log(p), mates: false }));
	return { uci, delayMs: think('think', candidates) };
}

/** The engine's value of each of `moves`, from one search over them all. */
async function rate(
	args: ChooseMoveArgs,
	moves: readonly (readonly [Uci, number])[],
	nodes: number
): Promise<Candidate[]> {
	const side = turnOf(args.fen);
	const result = await args.engine.search(
		{
			fen: args.fen,
			limit: { kind: 'nodes', nodes },
			multiPv: moves.length,
			searchMoves: moves.map(([uci]) => uci)
		},
		{ signal: args.signal }
	);
	return result.lines.map((line) => ({
		uci: line.pv[0]!,
		value: valueFor(line.score, side),
		mates: line.score.kind === 'mate' && line.score.winner === side,
		reply: line.pv[1]
	}));
}

/** The log-odds a move gains from opening principles, for bots that play by them. */
function principle(fen: Fen, uci: Uci, style: Style): number {
	return style.openingSense ? style.openingSense * openingScore(fen, uci) : 0;
}

function sample(
	options: readonly { uci: Uci; utility: number }[],
	temperature: number,
	r: number
): Uci {
	const top = Math.max(...options.map((o) => o.utility));
	if (temperature <= 0) return options.find((o) => o.utility === top)!.uci;
	const weights = options.map((o) => Math.exp((o.utility - top) / temperature));
	let left = r * weights.reduce((a, b) => a + b, 0);
	for (const [i, weight] of weights.entries()) {
		left -= weight;
		if (left < 0) return options[i]!.uci;
	}
	return options.at(-1)!.uci;
}

/**
 * Picks a book move by popularity among those the engine rates near the best, leaning toward
 * the bot's repertoire.
 */
async function bookMove(
	args: ChooseMoveArgs,
	style: Style,
	book: readonly Continuation[]
): Promise<Uci> {
	if (book.length === 1) return book[0]!.uci;
	const side = turnOf(args.fen);
	const result = await args.engine.search(
		{
			fen: args.fen,
			limit: { kind: 'nodes', nodes: 20_000 },
			multiPv: book.length,
			searchMoves: book.map((c) => c.uci)
		},
		{ signal: args.signal }
	);
	const values = new Map(result.lines.map((line) => [line.pv[0], valueFor(line.score, side)]));
	const best = Math.max(...values.values());
	const repertoire = repertoireOf(style);
	const playable = book.flatMap(({ uci, weight }) => {
		const value = values.get(uci);
		const steered = repertoire.has(epdOf(play(args.fen, uci)));
		if (value === undefined) return [];
		if (value < best - style.bookTolerance - (steered ? style.repertoireSlack : 0)) return [];
		return [{ uci, steered, popularity: style.bookSharpness * Math.log(weight) }];
	});
	const leaning = (uci: Uci) => leanOdds(args.fen, featuresOf(args.fen, uci), style, best, 0);
	// A repertoire move is at least repertoireBias times as likely as the most popular move.
	const top = Math.max(...playable.filter((o) => !o.steered).map((o) => o.popularity));
	const options = playable.map(({ uci, steered, popularity }) => ({
		uci,
		utility:
			(steered ? Math.max(popularity, top) + Math.log(style.repertoireBias) : popularity) +
			leaning(uci)
	}));
	return sample(options, 1, args.random());
}

const repertoires = new WeakMap<Style, ReadonlySet<string>>();

/**
 * The positions the bot steers toward: those after its own moves along its repertoire lines. A
 * line belongs to the side that makes its last move, so `e4 e5 f4` is a line for White and
 * `d4 f5` one for Black.
 */
function repertoireOf(style: Style): ReadonlySet<string> {
	let epds = repertoires.get(style);
	if (!epds) {
		epds = new Set(
			style.repertoire.flatMap((line) => {
				const parsed = fromPgn(line);
				if (!parsed.ok) throw new Error(`repertoire line ${line}: ${parsed.error.kind}`);
				const moves = parsed.game.moves;
				return replay(START_FEN, moves)
					.slice(1)
					.filter((_, ply) => (moves.length - 1 - ply) % 2 === 0)
					.map(epdOf);
			})
		);
		repertoires.set(style, epds);
	}
	return epds;
}

type Pace = 'forced' | 'book' | 'think';

function thinkTime(
	style: Style,
	pace: Pace,
	candidates: readonly Candidate[],
	clockMs: number | null,
	r: number
): number {
	const ms = (() => {
		if (pace === 'forced') return 250 + 250 * r;
		if (pace === 'book') return 350 + 0.3 * style.paceMs * r;
		const values = candidates.map((c) => c.value).sort((a, b) => b - a);
		const [best = 0, second = -Infinity] = values;
		if (best - second > 1) return 0.35 * style.paceMs * (0.7 + 0.6 * r);
		const close = values.filter((v) => v >= best - 0.15).length;
		const spread = style.paceSpread;
		return style.paceMs * (1 - spread + 2 * spread * r) * (1 + 0.1 * Math.min(close, 5));
	})();
	const hurried =
		clockMs === null ? ms : Math.min(ms * clamp(clockMs / 180_000, 0.2, 1), clockMs / 40);
	return Math.round(clamp(hurried, MIN_THINK_MS, MAX_THINK_MS));
}

function clamp(x: number, low: number, high: number): number {
	return Math.min(high, Math.max(low, x));
}
