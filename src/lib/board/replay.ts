/**
 * Replays the moves between two positions on the board instead of jumping straight from one to
 * the other. A jump goes back along the line on screen to the last position it shares with the
 * new line, then forward along the new one, at one even pace chosen so the whole replay stays
 * short however many moves it crosses.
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
/**
 * The time a replay takes at most, as a number of normal move animations, held within bounds so
 * a fast setting still shows the moves and a slow one stays brief.
 */
const SPAN_MOVES = 3.6;
const SPAN_MS = { min: 600, max: 900 } as const;

/** The longest a replay takes when a move animates over `stepMs`. */
export const replaySpan = (stepMs: number): number =>
	Math.min(SPAN_MS.max, Math.max(SPAN_MS.min, SPAN_MOVES * stepMs));

/**
 * How to replay `plies` moves when one move animates over `stepMs`. Empty when there is nothing
 * to replay: a single move, or an animation too short to show one.
 *
 * The replay takes `span · tanh(plies · stepMs / span)` in all: about one move animation per move
 * for a few moves, and never more than the span. It keeps one pace from start to end, so a short
 * jump plays at about a move's pace and a long one plays fast throughout. When a move would take
 * less than `MIN_STEP_MS`, the moves are spread evenly over as many equal steps as fit.
 */
export function replaySchedule(plies: number, stepMs: number): ReplayStep[] {
	if (plies < 2 || stepMs < MIN_STEP_MS) return [];
	const span = replaySpan(stepMs);
	const total = span * Math.tanh((plies * stepMs) / span);
	const count = Math.max(1, Math.min(plies, Math.floor(total / MIN_STEP_MS)));
	return Array.from({ length: count }, (_, k) => ({
		to: Math.round(((k + 1) * plies) / count),
		ms: total / count
	}));
}
