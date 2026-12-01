import { castlingSide } from 'chessops/chess';
import { squareFile, squareRank } from 'chessops/util';
import { moveOf, positionOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';

/** The last full move in which opening principles apply. */
export const OPENING_MOVES = 10;

const CENTRE_FILES = new Set([3, 4]);
const ROOK_FILES = new Set([0, 7]);

/**
 * How well a move follows the opening principles taught to beginners, in log-odds: central
 * pawns, developing a minor piece and castling score above 0; rook-pawn pushes, king walks and
 * rook lifts off the back rank below. Every move scores 0 after the opening.
 */
export function openingScore(fen: Fen, uci: Uci): number {
	if (Number(fen.split(' ')[5]) > OPENING_MOVES) return 0;
	const pos = positionOf(fen);
	const move = moveOf(pos, uci);
	const role = move && pos.board.getRole(move.from);
	if (!move || !role) return 0;
	const home = pos.turn === 'white' ? 0 : 7;
	switch (role) {
		case 'king':
			return castlingSide(pos, move) ? 2 : -2.5;
		case 'rook':
			return squareRank(move.to) === home ? 0 : -1.5;
		case 'knight':
			if (squareRank(move.from) !== home) return 0;
			return ROOK_FILES.has(squareFile(move.to)) ? 0.5 : 1.5;
		case 'bishop':
			return squareRank(move.from) === home ? 1.5 : 0;
		case 'pawn':
			if (CENTRE_FILES.has(squareFile(move.from))) return 1.5;
			return ROOK_FILES.has(squareFile(move.from)) ? -1.5 : 0;
		default:
			return 0;
	}
}
