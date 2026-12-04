import { attacks, between } from 'chessops/attacks';
import type { Board } from 'chessops/board';
import { makeBoardFen, parseFen } from 'chessops/fen';
import { SquareSet } from 'chessops/squareSet';
import type { Square } from 'chessops';
import {
	kingCastlesTo,
	makeSquare,
	opposite,
	parseSquare,
	rookCastlesTo,
	squareRank
} from 'chessops/util';
import { legalMoves, play, turnOf } from '#lib/chess/position.ts';
import type { Color, Fen, SquareName, Uci } from '#lib/chess/types.ts';

/** A move queued for one of the player's next turns. */
export interface Premove {
	readonly uci: Uci;
	/**
	 * It went onto one of the opponent's pieces, so it plays only while it still takes one: a
	 * capture whose piece has moved off its square is dropped, not played as a quiet move.
	 */
	readonly captures: boolean;
}

/**
 * Moves queued for the player's next turns, the first to play first. Each one is a premove in
 * the position the ones before it leave: it follows the piece's geometry and ignores check.
 */
export type Premoves = readonly Premove[];

/** The real position with the queued premoves played out, as far as the player's side goes. */
interface Virtual {
	readonly board: Board;
	/** The player's rooks that may still castle. */
	castling: SquareSet;
}

const lastRank = (color: Color) => (color === 'white' ? 7 : 0);

function pushes(board: Board, color: Color, from: Square): SquareSet {
	const step = color === 'white' ? 8 : -8;
	const one = from + step;
	if (board.has(one)) return SquareSet.empty();
	const two = one + step;
	const home = squareRank(from) === (color === 'white' ? 1 : 6);
	return home && !board.has(two) ? SquareSet.fromSquare(one).with(two) : SquareSet.fromSquare(one);
}

function castles(v: Virtual, color: Color, king: Square): SquareSet {
	let out = SquareSet.empty();
	for (const rook of v.castling) {
		if (!v.board.rook.intersect(v.board[color]).has(rook)) continue;
		if (between(king, rook).intersects(v.board.occupied)) continue;
		out = out.with(kingCastlesTo(color, rook > king ? 'h' : 'a'));
	}
	return out;
}

/**
 * Where the piece on `from` may premove. The opponent moves first, and that move may take one of
 * the player's pieces or clear a line, so a premove may land on any of the player's pieces but
 * the king, to recapture there, and a slider's line runs through the opponent's pieces up to the
 * first of the player's own. Pawns add their pushes and take on any square diagonally ahead.
 */
function destsFrom(v: Virtual, color: Color, from: Square): SquareSet {
	const piece = v.board.get(from);
	if (!piece || piece.color !== color) return SquareSet.empty();
	const own = v.board[color];
	const reach = attacks(piece, from, own).diff(own.intersect(v.board.king));
	if (piece.role === 'pawn') return reach.union(pushes(v.board, color, from));
	if (piece.role === 'king') return reach.union(castles(v, color, from));
	return reach;
}

/** The premove for these squares in `v`, promoting to a queen, or undefined when it is none. */
function premoveOf(v: Virtual, color: Color, uci: string): Premove | undefined {
	const from = parseSquare(uci.slice(0, 2));
	const to = parseSquare(uci.slice(2, 4));
	if (from === undefined || to === undefined || !destsFrom(v, color, from).has(to)) return;
	const promotes = v.board.pawn.has(from) && squareRank(to) === lastRank(color);
	return {
		uci: `${uci.slice(0, 4)}${promotes ? 'q' : ''}` as Uci,
		captures: v.board[opposite(color)].has(to)
	};
}

function apply(v: Virtual, color: Color, uci: Uci): void {
	const from = parseSquare(uci.slice(0, 2))!;
	const to = parseSquare(uci.slice(2, 4))!;
	const piece = v.board.take(from)!;
	if (piece.role === 'king') {
		const rook = [...v.castling].find((r) => kingCastlesTo(color, r > from ? 'h' : 'a') === to);
		if (rook !== undefined && Math.abs(to - from) === 2) {
			v.board.set(rookCastlesTo(color, rook > from ? 'h' : 'a'), v.board.take(rook)!);
		}
		v.castling = SquareSet.empty();
	}
	v.castling = v.castling.without(from);
	v.board.set(to, uci.length > 4 ? { role: 'queen', color } : piece);
}

function replay(fen: Fen, color: Color, queue: Premoves): Virtual {
	const setup = parseFen(fen).unwrap();
	const v: Virtual = {
		board: setup.board,
		castling: setup.castlingRights.intersect(SquareSet.backrank(color))
	};
	for (const premove of queue) apply(v, color, premove.uci);
	return v;
}

/** The pieces as the board shows them once every premove of `color` plays, as a FEN's first field. */
export function virtualPlacement(fen: Fen, color: Color, queue: Premoves): string {
	return makeBoardFen(replay(fen, color, queue).board);
}

/** Where each piece of `color` may premove once the queue plays, in the shape chessground takes. */
export function premoveDests(
	fen: Fen,
	color: Color,
	queue: Premoves
): Map<SquareName, SquareName[]> {
	const v = replay(fen, color, queue);
	const out = new Map<SquareName, SquareName[]>();
	for (const from of v.board[color]) {
		const dests = [...destsFrom(v, color, from)].map(makeSquare);
		if (dests.length) out.set(makeSquare(from), dests);
	}
	return out;
}

/**
 * The queue with the move between the squares of `uci` added, a pawn reaching the last rank
 * becoming a queen. The same queue when the move is no premove.
 */
export function enqueue(fen: Fen, color: Color, queue: Premoves, uci: string): Premoves {
	const premove = premoveOf(replay(fen, color, queue), color, uci);
	return premove ? [...queue, premove] : queue;
}

/**
 * What a press on a square does while the player premoves. None drops the queue: that takes an
 * explicit cancel.
 */
export type PremovePress =
	/** The selected piece premoves there. */
	| { readonly kind: 'premove'; readonly uci: Uci }
	/** It picks up the player's piece there, where the queued premoves leave it. */
	| { readonly kind: 'select'; readonly square: SquareName }
	/** It puts down whatever piece was picked up. */
	| { readonly kind: 'deselect' };

/**
 * What a press on `square` means with `queue` queued and the piece on `selected` picked up. A
 * square the selected piece can premove to takes the premove even when one of the player's
 * pieces stands there, to recapture on it. A selection that no longer holds a piece of the
 * player's counts as none.
 */
export function premovePress(
	fen: Fen,
	color: Color,
	queue: Premoves,
	selected: SquareName | null,
	square: SquareName
): PremovePress {
	const v = replay(fen, color, queue);
	const premove = selected && premoveOf(v, color, `${selected}${square}`);
	if (premove) return { kind: 'premove', uci: premove.uci };
	const at = v.board.get(parseSquare(square)!);
	return at?.color === color ? { kind: 'select', square } : { kind: 'deselect' };
}

/** Whether `uci`, legal in `fen`, takes a piece: one stands on its square, or a pawn changes file. */
function takes(fen: Fen, uci: Uci): boolean {
	const board = parseFen(fen).unwrap().board;
	const from = parseSquare(uci.slice(0, 2))!;
	const to = parseSquare(uci.slice(2, 4))!;
	return board.has(to) || (board.pawn.has(from) && (from & 7) !== (to & 7));
}

/**
 * What the queue does once the opponent's move lands and the player is to move in `fen`: the
 * first premove plays, and the rest wait for the next turns, up to the first that no longer
 * fits the position. Null when there is nothing to play, or when the first premove is illegal
 * now or was a capture that would now take nothing, which drops the whole queue.
 */
export function takeTurn(fen: Fen, queue: Premoves): { uci: Uci; rest: Premoves } | null {
	const [first, ...later] = queue;
	if (!first || !legalMoves(fen).includes(first.uci)) return null;
	if (first.captures && !takes(fen, first.uci)) return null;
	const color = turnOf(fen);
	const after = play(fen, first.uci);
	let rest: Premoves = [];
	for (const premove of later) {
		const fits = premoveOf(replay(after, color, rest), color, premove.uci);
		if (!fits) break;
		// Each premove keeps what it was queued as.
		rest = [...rest, { uci: fits.uci, captures: premove.captures }];
	}
	return { uci: first.uci, rest };
}
