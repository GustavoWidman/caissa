import { Chess } from 'chessops/chess';
import { opposite } from 'chessops/util';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import {
	fenOf,
	isCheck,
	legalMoves,
	moveOf,
	play,
	positionOf,
	turnOf
} from '#lib/chess/position.ts';
import type { Color, Fen, Score, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { BotMove, ChooseMoveArgs } from './index.ts';
import { styleOf, type Style } from './styles.ts';

/** Expected points for `side`: 1 a win, 0 a loss, from the logistic lichess uses for cp. */
export function pointsFor(score: Score, side: Color): number {
	if (score.kind === 'mate') return score.winner === side ? 1 : 0;
	const cp = side === 'white' ? score.cp : -score.cp;
	return 1 / (1 + Math.exp(-0.00368208 * cp));
}

interface Candidate {
	readonly uci: Uci;
	/** Expected points for the bot as it judges the move. */
	readonly points: number;
	readonly mates: boolean;
}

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

	if (random() < style.random) {
		const uci = moves[Math.floor(random() * moves.length)]!;
		return { uci, delayMs: think('think') };
	}

	const judged =
		random() < style.hope
			? await hopeCandidates(args.engine, fen, moves, args.signal)
			: await searchCandidates(args.engine, fen, style, args.signal);
	const seen = random() < style.missMate ? overlookMates(judged) : judged;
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
		points: pointsFor(line.score, side),
		mates: line.score.kind === 'mate' && line.score.winner === side
	}));
}

/**
 * Hope chess: each move is judged by what the bot could do next if the opponent passed. Threats
 * and captures look great, and a piece left hanging costs nothing. A check cannot be judged that
 * way, since the opponent must answer it, so it looks as good as the bot's best idea.
 */
async function hopeCandidates(
	engine: Engine,
	fen: Fen,
	moves: readonly Uci[],
	signal: AbortSignal | undefined
): Promise<Candidate[]> {
	const side = turnOf(fen);
	const judged: { uci: Uci; points: number | undefined }[] = [];
	for (const uci of moves) {
		const again = passed(play(fen, uci));
		if (!again) {
			judged.push({ uci, points: undefined });
			continue;
		}
		const result = await engine.search(
			{ fen: again, limit: { kind: 'depth', depth: 1 } },
			{ signal }
		);
		judged.push({ uci, points: pointsFor(result.score, side) });
	}
	const best = Math.max(0.5, ...judged.map((j) => j.points ?? 0));
	return judged.map(({ uci, points }) => ({ uci, points: points ?? best, mates: false }));
}

/** The position with the same side to move again, or undefined when the move gave check. */
function passed(fen: Fen): Fen | undefined {
	if (isCheck(fen)) return undefined;
	const setup = positionOf(fen).toSetup();
	const pos = Chess.fromSetup({ ...setup, turn: opposite(setup.turn), epSquare: undefined });
	return pos.isOk ? fenOf(pos.value) : undefined;
}

/** A missed mate: mating moves look no better than the best ordinary move. */
function overlookMates(candidates: readonly Candidate[]): Candidate[] {
	const ordinary = candidates.filter((c) => !c.mates).map((c) => c.points);
	if (!ordinary.length) return [...candidates];
	const best = Math.max(...ordinary);
	return candidates.map((c) => (c.mates ? { ...c, points: best } : c));
}

/** Each candidate's appeal: its expected points plus the pull of its kind of move. */
function utilities(fen: Fen, candidates: readonly Candidate[], style: Style) {
	const pos = positionOf(fen);
	return candidates.map(({ uci, points }) => {
		const move = moveOf(pos, uci)!;
		const capture =
			pos.board.has(move.to) || (pos.board.pawn.has(move.from) && move.to === pos.epSquare);
		const pawn = pos.board.pawn.has(move.from);
		const check = isCheck(play(fen, uci));
		const pull =
			(capture ? style.pull.capture : 0) +
			(check ? style.pull.check : 0) +
			(pawn ? style.pull.pawn : 0);
		return { uci, utility: points + pull };
	});
}

/** Softmax sampling: a move's chance falls by e for every `temperature` points it trails by. */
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

/** A book move from the bot's repertoire: the book moves close to the best one. */
async function bookMove(args: ChooseMoveArgs, style: Style, book: readonly Uci[]): Promise<Uci> {
	if (book.length === 1) return book[0]!;
	const side = turnOf(args.fen);
	const result = await args.engine.search(
		{
			fen: args.fen,
			limit: { kind: 'nodes', nodes: 20_000 },
			multiPv: book.length,
			searchMoves: book
		},
		{ signal: args.signal }
	);
	const rated = result.lines.map((line) => ({
		uci: line.pv[0]!,
		points: pointsFor(line.score, side)
	}));
	const best = Math.max(...rated.map((r) => r.points));
	const repertoire = rated.filter((r) => r.points >= best - style.bookTolerance);
	return repertoire[Math.floor(args.random() * repertoire.length)]!.uci;
}

type Pace = 'forced' | 'book' | 'think';

/**
 * How long a person of this style would take: a beat for forced and book moves, more when
 * several moves are close, less when one move stands out, and less as the clock runs down.
 */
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
		const points = candidates.map((c) => c.points).sort((a, b) => b - a);
		const [best = 0.5, second = 0] = points;
		if (best - second > 0.2) return 0.35 * style.paceMs * (0.7 + 0.6 * r);
		const close = points.filter((p) => p >= best - 0.03).length;
		return style.paceMs * (0.6 + 0.8 * r) * (1 + 0.1 * Math.min(close, 5));
	})();
	const hurried =
		clockMs === null ? ms : Math.min(ms * clamp(clockMs / 180_000, 0.2, 1), clockMs / 40);
	return Math.round(clamp(hurried, 100, 5000));
}

function clamp(x: number, low: number, high: number): number {
	return Math.min(high, Math.max(low, x));
}
