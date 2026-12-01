import { describe, expect, it } from 'vitest';
import { loadOpeningBook } from './openings.ts';
import {
	START_FEN,
	destsOf,
	legalMoves,
	outcomeOf,
	parseFenText,
	play,
	replay,
	sanOf
} from './position.ts';
import type { Uci } from './types.ts';

const fen = (text: string) => parseFenText(text)!;
const uci = (text: string) => text as Uci;

describe('moves', () => {
	it('has twenty legal moves at the start', () => {
		expect(legalMoves(START_FEN)).toHaveLength(20);
	});

	it('writes castling as the king two-square move and plays it', () => {
		const ready = fen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
		const moves = legalMoves(ready);
		expect(moves).toContain('e1g1');
		expect(moves).toContain('e1c1');
		expect(moves).not.toContain('e1h1');
		expect(play(ready, uci('e1g1'))).toBe('r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1');
		expect(sanOf(ready, uci('e1c1'))).toBe('O-O-O');
	});

	it('lists four promotions per promoting pawn move', () => {
		const promo = fen('8/P6k/8/8/8/8/8/K7 w - - 0 1');
		expect(legalMoves(promo).filter((m) => m.startsWith('a7'))).toEqual([
			'a7a8q',
			'a7a8r',
			'a7a8b',
			'a7a8n'
		]);
	});

	it('gives chessground the king two-square castling destination', () => {
		const ready = fen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
		expect(destsOf(ready).get('e1')).toContain('g1');
	});

	it('rejects text that is not a legal position', () => {
		expect(parseFenText('not a fen')).toBeUndefined();
		expect(parseFenText('8/8/8/8/8/8/8/8 w - - 0 1')).toBeUndefined();
	});
});

describe('outcomes', () => {
	it('finds fool’s mate', () => {
		const fens = replay(START_FEN, ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map(uci));
		expect(outcomeOf(fens)).toEqual({ winner: 'black', termination: 'checkmate' });
	});

	it('finds threefold repetition', () => {
		const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'].map(uci);
		const fens = replay(START_FEN, [...shuffle, ...shuffle]);
		expect(outcomeOf(fens)).toEqual({ winner: null, termination: 'threefold' });
		expect(outcomeOf(fens.slice(0, -1))).toBeNull();
	});

	it('finds stalemate', () => {
		expect(outcomeOf([fen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')])).toEqual({
			winner: null,
			termination: 'stalemate'
		});
	});
});

describe('opening book', () => {
	it('names the Sicilian and lists book replies', async () => {
		const book = await loadOpeningBook();
		const sicilian = play(play(START_FEN, uci('e2e4')), uci('c7c5'));
		expect(book.opening(sicilian)?.name).toBe('Sicilian Defense');
		expect(book.continuations(sicilian)).toContain('g1f3');
		expect(book.isBook(fen('8/8/8/8/8/k7/8/K7 w - - 0 1'))).toBe(false);
	});
});
