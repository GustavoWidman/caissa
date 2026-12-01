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
	moveOf,
	play,
	positionOf,
	replay,
	turnOf
} from '#lib/chess/position.ts';
import type { Color, Fen, Score, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { BotMove, ChooseMoveArgs } from './index.ts';
import { openingScore } from './principles.ts';
import { styleOf, type Style } from './styles.ts';

function valueFor(score: Score, side: Color): number {
	if (score.kind === 'mate') return (score.winner === side ? 1 : -1) * (5 - 0.02 * score.moves);
	const pawns = (side === 'white' ? score.cp : -score.cp) / 100;
	return Math.sign(pawns) * Math.log1p(Math.abs(pawns));
}

interface Candidate {
	readonly uci: Uci;
	readonly value: number;
	readonly mates: boolean;
}

/** The bounds of a bot's apparent thinking time per move. */
export const MIN_THINK_MS = 100;
export const MAX_THINK_MS = 5_000;

export async function chooseMove(args: ChooseMoveArgs): Promise<BotMove> {
	const { bot, fen, history, random, clockMs } = args;
	const style = styleOf(bot.id);
	const moves = legalMoves(fen);
	const think = (kind: Pace, candidates: readonly Candidate[] = []) =>
		thinkTime(style, kind, candidates, clockMs, random());
	if (moves.length === 1) return { uci: moves[0]!, delayMs: think('forced') };

	if (history.length < style.bookPlies) {
		const book = (await loadOpeningBook()).continuations(fen);
		if (book.length) return { uci: await bookMove(args, style, book), delayMs: think('book') };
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

	const judged =
		random() < style.hope
			? await hopeCandidates(args.engine, fen, moves, args.signal)
			: await searchCandidates(args.engine, fen, style, args.signal);
	const seen = blind ? overlookMates(judged) : judged;
	const uci = sample(utilities(fen, seen, style), style.temperature, random());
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
		mates: line.score.kind === 'mate' && line.score.winner === side
	}));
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

function utilities(fen: Fen, candidates: readonly Candidate[], style: Style) {
	const pos = positionOf(fen);
	return candidates.map(({ uci, value }) => {
		const move = moveOf(pos, uci)!;
		const capture =
			pos.board.has(move.to) || (pos.board.pawn.has(move.from) && move.to === pos.epSquare);
		const pawn = pos.board.pawn.has(move.from);
		const check = isCheck(play(fen, uci));
		const pull =
			(capture ? style.pull.capture : 0) +
			(check ? style.pull.check : 0) +
			(pawn ? style.pull.pawn : 0);
		return { uci, utility: value + pull + style.temperature * principle(fen, uci, style) };
	});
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

/** How many times more often a bot picks a book move that stays on its repertoire. */
const REPERTOIRE_BIAS = 10;
/** How far below the best book move's value a repertoire move may fall and still be played. */
const REPERTOIRE_SLACK = 0.4;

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
	const options = book.flatMap(({ uci, weight }) => {
		const value = values.get(uci);
		const steered = repertoire.has(epdOf(play(args.fen, uci)));
		if (value === undefined) return [];
		if (value < best - style.bookTolerance - (steered ? REPERTOIRE_SLACK : 0)) return [];
		const bias = steered ? Math.log(REPERTOIRE_BIAS) : 0;
		return [{ uci, utility: style.bookSharpness * Math.log(weight) + bias }];
	});
	return sample(options, 1, args.random());
}

const repertoires = new WeakMap<Style, ReadonlySet<string>>();

/** Every position along the bot's repertoire lines. */
function repertoireOf(style: Style): ReadonlySet<string> {
	let epds = repertoires.get(style);
	if (!epds) {
		epds = new Set(
			style.repertoire.flatMap((line) => {
				const parsed = fromPgn(line);
				if (!parsed.ok) throw new Error(`repertoire line ${line}: ${parsed.error.kind}`);
				return replay(START_FEN, parsed.game.moves).slice(1).map(epdOf);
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
		return style.paceMs * (0.6 + 0.8 * r) * (1 + 0.1 * Math.min(close, 5));
	})();
	const hurried =
		clockMs === null ? ms : Math.min(ms * clamp(clockMs / 180_000, 0.2, 1), clockMs / 40);
	return Math.round(clamp(hurried, MIN_THINK_MS, MAX_THINK_MS));
}

function clamp(x: number, low: number, high: number): number {
	return Math.min(high, Math.max(low, x));
}
