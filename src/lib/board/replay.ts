/**
 * Replays the moves between two positions on the board instead of jumping straight from one to
 * the other. A jump goes back along the line on screen to the last position it shares with the
 * new line, then forward along the new one, and plays at a pace that starts near a normal move's
 * and speeds up so the whole replay stays short however many moves it crosses.
 */
import { ROLES, type Piece, type Role } from 'chessops';
import type { Board } from 'chessops/board';
import { parseBoardFen } from 'chessops/fen';
import { makeSquare } from 'chessops/util';
import type { Color, Fen, SquareName } from '#lib/chess/types.ts';

/** The positions a jump passes through, from the one on screen to the target, both included. */
export interface Route {
	readonly positions: readonly Fen[];
	/** The line from the start to `positions[index]`. */
	lineAt(index: number): readonly Fen[];
}

/**
 * The way from the end of line `from` to the end of line `to`: back along `from` to the last
 * position the two share, then forward along `to`. Null when they do not share the first one.
 */
export function routeBetween(from: readonly Fen[], to: readonly Fen[]): Route | null {
	let shared = 0;
	while (shared < from.length && shared < to.length && from[shared] === to[shared]) shared++;
	if (shared === 0) return null;
	const back = from.length - shared;
	return {
		positions: [...from.slice(shared - 1).reverse(), ...to.slice(shared)],
		lineAt: (index) =>
			index <= back ? from.slice(0, from.length - index) : to.slice(0, shared + index - back)
	};
}

/** The pieces of a position, as the first field of its FEN. */
export const placementOf = (fen: Fen): string => fen.split(' ')[0]!;

/**
 * A piece to put on the board, without animating, before it animates from one position to the
 * next. It makes a promotion slide: forward, the pawn becomes the new piece on its own square and
 * then moves; backward, the new piece becomes a pawn on the last rank and then moves back. Null
 * when the two positions are not a promotion apart.
 */
export function stagedPiece(from: Fen, to: Fen): { square: SquareName; piece: Piece } | null {
	const before = parseBoardFen(placementOf(from)).unwrap();
	const after = parseBoardFen(placementOf(to)).unwrap();
	for (const color of ['white', 'black'] as const) {
		const forward = promotion(before, after, color);
		if (forward) return { square: forward.pawn, piece: { role: forward.role, color } };
		const backward = promotion(after, before, color);
		if (backward) return { square: backward.to, piece: { role: 'pawn', color } };
	}
	return null;
}

/**
 * The pawn of `color` that left `pawns` and the piece it became in `promoted`, when one move of
 * that colour leads from the one board to the other by a promotion.
 */
function promotion(pawns: Board, promoted: Board, color: Color) {
	const own = (board: Board, role: Role) => board[role].intersect(board[color]);
	const gone = own(pawns, 'pawn').diff(own(promoted, 'pawn'));
	if (gone.size() !== 1 || own(promoted, 'pawn').diff(own(pawns, 'pawn')).nonEmpty()) return null;
	for (const role of ROLES) {
		if (role === 'pawn' || role === 'king') continue;
		const made = own(promoted, role).diff(own(pawns, role));
		if (made.size() === 1)
			return { pawn: makeSquare(gone.first()!), to: makeSquare(made.first()!), role };
	}
	return null;
}

/** One step of a replay: the board animates to `positions[to]` of the route over `ms`. */
export interface ReplayStep {
	readonly to: number;
	readonly ms: number;
}

/**
 * The shortest step a replay takes. Chessground skips animations under 70 ms, and a slide much
 * shorter than this reads as a jump; once moves come faster, a step plays several at once.
 */
export const MIN_STEP_MS = 80;
/** The time a replay takes at most, as a number of normal move animations... */
const SPAN_MOVES = 3.6;
/** ...held within these bounds, so a fast setting still shows the moves and a slow one stays brief. */
const SPAN_MS = { min: 600, max: 900 } as const;

/** The longest a replay takes when a move animates over `stepMs`. */
export const replaySpan = (stepMs: number): number =>
	Math.min(SPAN_MS.max, Math.max(SPAN_MS.min, SPAN_MOVES * stepMs));

/**
 * How to replay `plies` moves when one move animates over `stepMs`. Empty when there is nothing
 * to replay: a single move, or an animation too short to show one.
 *
 * The replay takes `span · tanh(plies · stepMs / span)` in all: about one move animation per move
 * for a few moves, and never more than the span. The first move plays at the normal pace and the
 * pace then grows exponentially, just enough to end on time, so a long jump starts readable and
 * ends in a rush. Moves that would take less than `MIN_STEP_MS` share a step, and the steps are
 * then evened out so none lasts longer than the one before.
 */
export function replaySchedule(plies: number, stepMs: number): ReplayStep[] {
	if (plies < 2 || stepMs < MIN_STEP_MS) return [];
	const span = replaySpan(stepMs);
	const total = span * Math.tanh((plies * stepMs) / span);
	const growth = paceGrowth((plies * stepMs) / total);
	/** When the `i`-th move ends: the integral of a pace growing by `1 + growth` over the replay. */
	const end = (i: number) =>
		growth === 0
			? (total * i) / plies
			: (total * Math.log1p((growth * i) / plies)) / Math.log1p(growth);

	const ends: number[] = [];
	let start = 0;
	for (let i = 1; i <= plies; i++) {
		if (end(i) - start < MIN_STEP_MS && i < plies) continue;
		// What is left at the end joins the step before when it is too short for one of its own.
		if (end(i) - start < MIN_STEP_MS && ends.length) ends.pop();
		ends.push(i);
		start = end(i);
	}
	const lengths = ends.map((to, k) => end(to) - end(k ? ends[k - 1]! : 0));
	return nonIncreasing(lengths).map((ms, k) => ({ to: ends[k]!, ms }));
}

/**
 * How much faster the last move plays than the first so that `plies` moves started at the normal
 * pace end in `total`: the `g` with `g / ln(1 + g) = plies · stepMs / total`, by bisection.
 */
function paceGrowth(ratio: number): number {
	const of = (g: number) => g / Math.log1p(g);
	if (ratio <= 1 + 1e-9) return 0;
	let low = 0;
	let high = 1;
	while (of(high) < ratio) high *= 2;
	for (let i = 0; i < 60; i++) {
		const mid = (low + high) / 2;
		if (of(mid) < ratio) low = mid;
		else high = mid;
	}
	return (low + high) / 2;
}

/**
 * The closest sequence to `values` in which no value exceeds the one before, with the same sum:
 * each run that would rise is replaced by its mean.
 */
function nonIncreasing(values: readonly number[]): number[] {
	const runs: { sum: number; count: number }[] = [];
	for (const value of values) {
		runs.push({ sum: value, count: 1 });
		while (runs.length > 1) {
			const last = runs.at(-1)!;
			const before = runs.at(-2)!;
			if (before.sum / before.count >= last.sum / last.count) break;
			runs.pop();
			before.sum += last.sum;
			before.count += last.count;
		}
	}
	return runs.flatMap((run) => Array<number>(run.count).fill(run.sum / run.count));
}
