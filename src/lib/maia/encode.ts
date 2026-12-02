import type { Role } from 'chessops/types';
import { parseUci } from 'chessops/util';
import { legalMoves, positionOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';

/**
 * The tensors Maia 3 reads and writes. The board is always seen from the side to move: a
 * position with Black to move is flipped top to bottom with the colours swapped, and the moves
 * the model names are flipped the same way.
 */

/** Positions the model reads: the current one and the seven before it. */
export const HISTORY = 8;
const CHANNELS = 12;
/** The width of one square's input: twelve piece channels for each position in the history. */
export const SQUARE_WIDTH = HISTORY * CHANNELS;
/** 64 × 64 from-to pairs, then 8 × 8 × 4 promotions from the seventh rank to the eighth. */
export const MOVES = 64 * 64 + 256;

const ROLES: readonly Role[] = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const PROMOTIONS: readonly Role[] = ['queen', 'rook', 'bishop', 'knight'];

const flip = (square: number) => square ^ 56;

/**
 * The model's input for the latest of `fens`: each square's pieces in the last eight positions,
 * oldest first, every position seen from its own side to move. A game shorter than eight
 * positions repeats its first one in front.
 */
export function encodeHistory(fens: readonly Fen[]): Float32Array {
	const recent = fens.slice(-HISTORY);
	const slots = [...Array<Fen>(HISTORY - recent.length).fill(recent[0]!), ...recent];
	const out = new Float32Array(64 * SQUARE_WIDTH);
	for (const [slot, fen] of slots.entries()) {
		const pos = positionOf(fen);
		const mirror = pos.turn === 'black';
		for (const square of pos.board.occupied) {
			const piece = pos.board.get(square)!;
			const own = (piece.color === 'white') !== mirror;
			const channel = ROLES.indexOf(piece.role) + (own ? 0 : 6);
			const at = mirror ? flip(square) : square;
			out[at * SQUARE_WIDTH + slot * CHANNELS + channel] = 1;
		}
	}
	return out;
}

/** Where the model scores a move, for the side to move in `fen`. */
export function moveIndex(uci: Uci, blackToMove: boolean): number {
	const move = parseUci(uci);
	if (!move || !('from' in move)) throw new Error(`not a board move: ${uci}`);
	const from = blackToMove ? flip(move.from) : move.from;
	const to = blackToMove ? flip(move.to) : move.to;
	if (!move.promotion) return from * 64 + to;
	return 4096 + ((from & 7) * 8 + (to & 7)) * 4 + PROMOTIONS.indexOf(move.promotion);
}

/** Each legal move's probability under the model's move logits, highest first. */
export function movePolicy(fen: Fen, logits: Float32Array): [Uci, number][] {
	const black = positionOf(fen).turn === 'black';
	const scored = legalMoves(fen).map((uci): [Uci, number] => [uci, logits[moveIndex(uci, black)]!]);
	const top = Math.max(...scored.map(([, l]) => l));
	let total = 0;
	for (const entry of scored) {
		entry[1] = Math.exp(entry[1] - top);
		total += entry[1];
	}
	return scored.map(([uci, w]): [Uci, number] => [uci, w / total]).sort((a, b) => b[1] - a[1]);
}
