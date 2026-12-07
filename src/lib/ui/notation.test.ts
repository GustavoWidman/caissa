import { describe, expect, it } from 'vitest';
import { FIGURINES } from './figurines.ts';
import { notation, type NotationSegment } from './notation.ts';

/** The segments written out: a figurine as its letter in braces, `{N}` White's, `{n}` Black's. */
const written = (segments: NotationSegment[]) =>
	segments
		.map((s) =>
			s.kind === 'text' ? s.text : `{${s.color === 'white' ? s.piece : s.piece.toLowerCase()}}`
		)
		.join('');

const read = (text: string, color?: Parameters<typeof notation>[1]) =>
	written(notation(text, color));

describe('notation', () => {
	it('draws the piece of a move as its figurine', () => {
		expect(notation('Nf3')).toEqual([
			{ kind: 'piece', piece: 'N', color: 'white' },
			{ kind: 'text', text: 'f3' }
		]);
		expect(read('Nbd7')).toBe('{N}bd7');
		expect(read('R1e2')).toBe('{R}1e2');
		expect(read('Qh4xe1#')).toBe('{Q}h4xe1#');
		expect(read('Kxh7+')).toBe('{K}xh7+');
	});

	it('draws a promoted piece as its figurine and leaves pawn moves and castling be', () => {
		expect(read('e8=Q')).toBe('e8={Q}');
		expect(read('exd1=N+')).toBe('exd1={N}+');
		expect(read('e4')).toBe('e4');
		expect(read('dxe5')).toBe('dxe5');
		expect(read('O-O')).toBe('O-O');
		expect(read('O-O-O+')).toBe('O-O-O+');
	});

	it('draws the moves a sentence names and leaves its words be', () => {
		expect(read('Nf3 was best.')).toBe('{N}f3 was best.');
		expect(read('Play Bxf7+, then Qh5.')).toBe('Play {B}xf7+, then {Q}h5.');
		expect(read('Your Knight falls to Bc4. Be quick.')).toBe(
			'Your Knight falls to {B}c4. Be quick.'
		);
		expect(read('Nf3!? and Qa1?')).toBe('{N}f3!? and {Q}a1?');
		expect(read('The Ka1 square')).toBe('The {K}a1 square');
		expect(read('Kd2x is not a move, nor NE4')).toBe('Kd2x is not a move, nor NE4');
	});

	it('draws the moves in the colour given, outline when none is', () => {
		expect(read('Play Nf3.', 'black')).toBe('Play {n}f3.');
		expect(read('Play Nf3.', 'white')).toBe('Play {N}f3.');
		expect(read('e8=Q', 'black')).toBe('e8={q}');
	});

	it('takes the colour from a move number and alternates along the line', () => {
		expect(read('5...Nxe4 6.Bd3 Qe7')).toBe('5...{n}xe4 6.{B}d3 {q}e7');
		expect(read('12. Nf3 Nc6 13. Bb5')).toBe('12. {N}f3 {n}c6 13. {B}b5');
		expect(read('12… Bg4 13. h3 Bh5')).toBe('12… {b}g4 13. h3 {b}h5');
		expect(read('Qxh7+ Kxh7', 'white')).toBe('{Q}xh7+ {k}xh7');
	});

	it('starts each line afresh after words', () => {
		expect(read('Nf3 was best, as 3...Nc6 4. Bb5 shows. Then Re1.')).toBe(
			'{N}f3 was best, as 3...{n}c6 4. {B}b5 shows. Then {R}e1.'
		);
		expect(read('Black takes with 7...Bxe4. Ne5 holds.', 'white')).toBe(
			'Black takes with 7...{b}xe4. {N}e5 holds.'
		);
	});

	it('keeps every character of the text', () => {
		const text = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. O-O b5?! e8=Q, Kxh7#';
		const back = notation(text)
			.map((s) => (s.kind === 'text' ? s.text : s.piece))
			.join('');
		expect(back).toBe(text);
	});
});

describe('figurines', () => {
	it('has an outline and a solid glyph for every piece', () => {
		for (const piece of ['K', 'Q', 'R', 'B', 'N'] as const) {
			const { white, black } = FIGURINES[piece];
			expect(white.d).toMatch(/^M/);
			expect(black.d).toMatch(/^M/);
			expect(white.d).not.toBe(black.d);
			expect(white.width).toBeGreaterThan(0);
		}
	});
});
