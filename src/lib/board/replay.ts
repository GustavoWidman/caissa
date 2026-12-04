/**
 * Replays the moves of a short jump between two positions on the board instead of jumping straight
 * from one to the other. A jump goes back along the line on screen to the last position it shares
 * with the new line, then forward along the new one, a move at a time.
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
 * shorter than this reads as a jump.
 */
export const MIN_STEP_MS = 80;
/**
 * The most moves a jump replays. A longer jump would churn the whole board for most of a second,
 * so the board goes straight to its target in one animation instead.
 */
export const MAX_REPLAY_PLIES = 3;

/**
 * How to replay `plies` moves when one move animates over `stepMs`: one step per move, each a
 * little quicker than a move on its own. Empty when the jump goes straight to its target: a single
 * move, a jump of more than `MAX_REPLAY_PLIES`, or an animation too short to show a move.
 */
export function replaySchedule(plies: number, stepMs: number): ReplayStep[] {
	if (plies < 2 || plies > MAX_REPLAY_PLIES || stepMs < MIN_STEP_MS) return [];
	const ms = Math.max(MIN_STEP_MS, 0.8 * stepMs);
	return Array.from({ length: plies }, (_, k) => ({ to: k + 1, ms }));
}
