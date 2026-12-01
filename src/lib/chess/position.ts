import { Chess, castlingSide, normalizeMove } from 'chessops/chess';
import { chessgroundDests } from 'chessops/compat';
import { INITIAL_FEN, makeFen, parseFen } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import { kingCastlesTo, makeUci, parseUci } from 'chessops/util';
import type { NormalMove } from 'chessops';
import type { Color, Fen, GameResult, SquareName, Uci } from './types.ts';

export const START_FEN = INITIAL_FEN as Fen;

/** Parses untrusted text into a Fen, or returns undefined when it is not a legal position. */
export function parseFenText(text: string): Fen | undefined {
	const setup = parseFen(text.trim());
	if (setup.isErr) return undefined;
	const pos = Chess.fromSetup(setup.value);
	return pos.isOk ? (makeFen(pos.value.toSetup()) as Fen) : undefined;
}

export function isUci(text: string): text is Uci {
	return /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(text);
}

export function positionOf(fen: Fen): Chess {
	return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

export function fenOf(pos: Chess): Fen {
	return makeFen(pos.toSetup()) as Fen;
}

/** The FEN without its move counters: equal for repeated positions. */
export function epdOf(fen: Fen): string {
	return fen.split(' ').slice(0, 4).join(' ');
}

export function turnOf(fen: Fen): Color {
	return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/** The chessops move for a UCI string in this position, or undefined when it is illegal. */
export function moveOf(pos: Chess, uci: Uci): NormalMove | undefined {
	const parsed = parseUci(uci);
	if (!parsed || !('from' in parsed)) return undefined;
	const move = normalizeMove(pos, parsed) as NormalMove;
	return pos.isLegal(move) ? move : undefined;
}

/** Standard UCI for a legal chessops move, writing castling as the king's two-square move. */
export function uciOf(pos: Chess, move: NormalMove): Uci {
	const side = castlingSide(pos, move);
	const to = side ? kingCastlesTo(pos.turn, side) : move.to;
	return makeUci({ ...move, to }) as Uci;
}

export function play(fen: Fen, uci: Uci): Fen {
	const pos = positionOf(fen);
	const move = moveOf(pos, uci);
	if (!move) throw new Error(`illegal move ${uci} in ${fen}`);
	pos.play(move);
	return fenOf(pos);
}

export function sanOf(fen: Fen, uci: Uci): string {
	const pos = positionOf(fen);
	const move = moveOf(pos, uci);
	if (!move) throw new Error(`illegal move ${uci} in ${fen}`);
	return makeSan(pos, move);
}

/** Every position of a game: index 0 is the start, index i follows the i-th move. */
export function replay(startFen: Fen, moves: readonly Uci[]): Fen[] {
	const fens = [startFen];
	let fen = startFen;
	for (const uci of moves) fens.push((fen = play(fen, uci)));
	return fens;
}

const PROMOTIONS = ['queen', 'rook', 'bishop', 'knight'] as const;

export function legalMoves(fen: Fen): Uci[] {
	const pos = positionOf(fen);
	const out: Uci[] = [];
	for (const [from, dests] of pos.allDests()) {
		for (const to of dests) {
			const promotes = pos.board.pawn.has(from) && (to >> 3 === 0 || to >> 3 === 7);
			if (promotes)
				for (const promotion of PROMOTIONS) out.push(uciOf(pos, { from, to, promotion }));
			else out.push(uciOf(pos, { from, to }));
		}
	}
	return out;
}

/** Legal destinations per square in the shape chessground takes, castling as the king's two-square move. */
export function destsOf(fen: Fen): Map<SquareName, SquareName[]> {
	return chessgroundDests(positionOf(fen), { chess960: false });
}

export function isCheck(fen: Fen): boolean {
	return positionOf(fen).isCheck();
}

/** How the game ended at the last position of `fens`, or null when it goes on. */
export function outcomeOf(fens: readonly Fen[]): GameResult | null {
	const last = fens.at(-1);
	if (!last) return null;
	const pos = positionOf(last);
	if (pos.isCheckmate())
		return { winner: pos.turn === 'white' ? 'black' : 'white', termination: 'checkmate' };
	if (pos.isStalemate()) return { winner: null, termination: 'stalemate' };
	if (pos.isInsufficientMaterial()) return { winner: null, termination: 'insufficient' };
	if (pos.halfmoves >= 100) return { winner: null, termination: 'fifty-move' };
	const epd = epdOf(last);
	if (fens.filter((fen) => epdOf(fen) === epd).length >= 3)
		return { winner: null, termination: 'threefold' };
	return null;
}
