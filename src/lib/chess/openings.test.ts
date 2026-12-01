import { beforeAll, describe, expect, it } from 'vitest';
import { loadOpeningBook, openingAlong, type OpeningBook } from './openings.ts';
import { START_FEN, parseFenText, play, replay, sanOf } from './position.ts';
import type { Fen, Uci } from './types.ts';

const line = (text: string) => replay(START_FEN, text.split(' ') as Uci[]);

let book: OpeningBook;
beforeAll(async () => {
	book = await loadOpeningBook();
});

function shares(fen: Fen): Map<string, number> {
	const options = book.continuations(fen);
	const total = options.reduce((sum, o) => sum + o.weight, 0);
	return new Map(options.map((o) => [sanOf(fen, o.uci), o.weight / total]));
}

describe('opening book', () => {
	it('names the Sicilian and lists book replies', () => {
		const sicilian = line('e2e4 c7c5').at(-1)!;
		expect(book.opening(sicilian)?.name).toBe('Sicilian Defense');
		expect(book.continuations(sicilian).map((c) => c.uci)).toContain('g1f3');
		expect(book.isBook(parseFenText('8/8/8/8/8/k7/8/K7 w - - 0 1')!)).toBe(false);
	});

	it('weights first moves like club play', () => {
		const first = shares(START_FEN);
		expect(first.get('e4')).toBeGreaterThan(0.35);
		expect(first.get('d4')).toBeGreaterThan(0.25);
		expect(first.get('e4')! + first.get('d4')!).toBeGreaterThan(0.7);
		expect(first.get('Nf3')).toBeGreaterThan(first.get('b4')! * 10);
		expect(first.get('g4')).toBeLessThan(0.005);
	});

	it('weights 1.e5 and 1.c5 as the main replies to 1.e4', () => {
		const replies = [...shares(play(START_FEN, 'e2e4' as Uci))].sort((a, b) => b[1] - a[1]);
		expect(replies.slice(0, 2).map(([san]) => san)).toEqual(['e5', 'c5']);
	});
});

describe('openingAlong', () => {
	const najdorf = 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6';

	it('names the deepest named position', () => {
		expect(openingAlong(book, line('e2e4 c7c5'))?.name).toBe('Sicilian Defense');
		expect(openingAlong(book, line(najdorf))?.name).toBe('Sicilian Defense: Najdorf Variation');
	});

	it('keeps the name after the line leaves the book', () => {
		const left = line(`${najdorf} e1d2 h7h6`);
		expect(book.isBook(left.at(-1)!)).toBe(false);
		expect(openingAlong(book, left)).toEqual(openingAlong(book, line(najdorf)));
	});

	it('has no name before the first move', () => {
		expect(openingAlong(book, [START_FEN])).toBeUndefined();
	});
});
