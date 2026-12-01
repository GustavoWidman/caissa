import {
	between,
	bishopAttacks,
	kingAttacks,
	knightAttacks,
	pawnAttacks,
	ray,
	rookAttacks
} from 'chessops/attacks';
import type { Board } from 'chessops/board';
import type { Chess } from 'chessops/chess';
import { SquareSet } from 'chessops/squareSet';
import { opposite } from 'chessops/util';
import type { NormalMove, Square } from 'chessops';
import type { Color, Role } from './types.ts';

export const PIECE_VALUE: Readonly<Record<Role, number>> = {
	pawn: 1,
	knight: 3,
	bishop: 3,
	rook: 5,
	queen: 9,
	king: 0
};

/** Pieces of `color` among `occupied` that attack `square`, seen through `occupied`. */
export function attackersOf(
	board: Board,
	square: Square,
	color: Color,
	occupied: SquareSet = board.occupied
): SquareSet {
	return board[color].intersect(occupied).intersect(
		rookAttacks(square, occupied)
			.intersect(board.rooksAndQueens())
			.union(bishopAttacks(square, occupied).intersect(board.bishopsAndQueens()))
			.union(knightAttacks(square).intersect(board.knight))
			.union(kingAttacks(square).intersect(board.king))
			.union(pawnAttacks(opposite(color), square).intersect(board.pawn))
	);
}

/**
 * Pieces of `color` that bear on `square` directly or from behind a piece that bears on it
 * first, such as a queen behind a rook on the same file.
 */
export function attackersWithXrays(board: Board, square: Square, color: Color): SquareSet {
	let found = SquareSet.empty();
	let occupied = board.occupied;
	for (;;) {
		const direct = attackersOf(board, square, 'white', occupied).union(
			attackersOf(board, square, 'black', occupied)
		);
		if (direct.isEmpty()) return found.intersect(board[color]);
		found = found.union(direct);
		occupied = occupied.diff(direct);
	}
}

/** The king counts as priceless in an exchange: it may only capture last. */
const exchangeValue = (role: Role) => (role === 'king' ? 100 : PIECE_VALUE[role]);

function leastValuable(board: Board, squares: Iterable<Square>): Square | undefined {
	let best: Square | undefined;
	let bestValue = Infinity;
	for (const square of squares) {
		const value = exchangeValue(board.getRole(square)!);
		if (best === undefined || value < bestValue) [best, bestValue] = [square, value];
	}
	return best;
}

/**
 * Whether the piece on `square` is pinned to its own king, among the pieces still in
 * `occupied`, so that it may not capture on `target` off the line of the pin.
 */
function pinnedAway(board: Board, square: Square, target: Square, occupied: SquareSet): boolean {
	const color = board.getColor(square)!;
	const king = board.kingOf(color);
	if (king === undefined || king === square) return false;
	const enemy = board[opposite(color)].intersect(occupied);
	const unblocked = occupied.without(square);
	const pinners = rookAttacks(king, unblocked)
		.intersect(board.rooksAndQueens())
		.union(bishopAttacks(king, unblocked).intersect(board.bishopsAndQueens()))
		.intersect(enemy);
	for (const pinner of pinners)
		if (between(king, pinner).has(square) && !ray(king, pinner).has(target)) return true;
	return false;
}

/**
 * Static exchange evaluation of `move` for the side whose piece moves: the material it wins
 * when both sides keep capturing on the destination with their least valuable piece and
 * either side may stop. A piece pinned to its king takes part only along the line of the pin.
 */
export function see(board: Board, move: NormalMove): number {
	const mover = board.get(move.from);
	if (!mover) return 0;
	const target = board.getRole(move.to);
	const enPassant = !target && mover.role === 'pawn' && (move.to - move.from) % 8 !== 0;
	const promotion = move.promotion ? PIECE_VALUE[move.promotion] - PIECE_VALUE.pawn : 0;
	const gains = [(target ? PIECE_VALUE[target] : enPassant ? PIECE_VALUE.pawn : 0) + promotion];
	let onSquare = exchangeValue(move.promotion ?? mover.role);
	let occupied = board.occupied.without(move.from);
	if (enPassant) occupied = occupied.without(move.to + (mover.color === 'white' ? -8 : 8));
	let side = opposite(mover.color);
	for (;;) {
		const attackers = [...attackersOf(board, move.to, side, occupied)].filter(
			(square) => !pinnedAway(board, square, move.to, occupied)
		);
		const attacker = leastValuable(board, attackers);
		if (attacker === undefined) break;
		const role = board.getRole(attacker)!;
		const rest = occupied.without(attacker);
		if (role === 'king' && attackersOf(board, move.to, opposite(side), rest).nonEmpty()) break;
		gains.push(onSquare - gains.at(-1)!);
		onSquare = exchangeValue(role);
		occupied = rest;
		side = opposite(side);
	}
	for (let i = gains.length - 1; i > 0; i--) gains[i - 1] = -Math.max(-gains[i - 1]!, gains[i]!);
	return gains[0]!;
}

/** Material of `color` minus material of the other side, in pawns. */
export function materialBalance(board: Board, color: Color): number {
	let total = 0;
	for (const [, piece] of board)
		total += (piece.color === color ? 1 : -1) * PIECE_VALUE[piece.role];
	return total;
}

/** A copy of `pos` with the other side to move, or undefined when that is not a legal position. */
export function withTurn(pos: Chess, turn: Color): Chess | undefined {
	if (pos.turn === turn) return pos;
	const flipped = pos.clone();
	flipped.turn = turn;
	flipped.epSquare = undefined;
	const king = flipped.board.kingOf(opposite(turn));
	if (king === undefined) return undefined;
	return attackersOf(flipped.board, king, turn).isEmpty() ? flipped : undefined;
}
