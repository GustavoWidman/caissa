import { describe, expect, it } from 'vitest';
import type { Fen, Uci } from '#lib/chess/types.ts';
import { BACK_RANK } from './fixtures.ts';
import type { Puzzle, PuzzleId } from './index.ts';
import { judge, lineOf, solverOf } from './solve.ts';

const uci = (text: string) => text as Uci;

/** White castles, then goes on: the solution writes castling as the king's two-square move. */
const CASTLES: Puzzle = {
	id: 'castle' as PuzzleId,
	fen: '4k3/8/8/8/8/8/8/4K2R b K - 0 1' as Fen,
	moves: ['e8d8', 'e1g1', 'd8c8', 'f1f8'] as Uci[],
	rating: 1200,
	deviation: 80,
	themes: ['castling']
};

/** The pawn has to become a knight, which takes the queen next. */
const UNDERPROMOTES: Puzzle = {
	id: 'knight' as PuzzleId,
	fen: '8/P1q2k2/8/8/8/8/8/7K b - - 0 1' as Fen,
	moves: ['f7e7', 'a7a8n', 'e7d7', 'a8c7'] as Uci[],
	rating: 1800,
	deviation: 80,
	themes: ['underPromotion']
};

describe('judge', () => {
	it('takes the solution’s move, and its last move solves the puzzle', () => {
		expect(judge(BACK_RANK, 1, uci('a1a8'))).toBe('solved');
		expect(judge(CASTLES, 1, uci('e1g1'))).toBe('right');
	});

	it('takes any other mate on the last move, as lichess does', () => {
		expect(judge(BACK_RANK, 1, uci('b1b8'))).toBe('solved');
	});

	it('takes a mate that comes before the solution’s last move', () => {
		const longer = { ...BACK_RANK, moves: ['g8h8', 'a1a7', 'h7h6', 'a7a8'] as Uci[] };
		expect(judge(longer, 1, uci('b1b8'))).toBe('solved');
		expect(judge(longer, 1, uci('a1a7'))).toBe('right');
	});

	it('marks a move off the solution wrong, a check included', () => {
		expect(judge(BACK_RANK, 1, uci('a1a7'))).toBe('wrong');
		expect(judge(BACK_RANK, 1, uci('g1f1'))).toBe('wrong');
		expect(judge(CASTLES, 1, uci('h1h8'))).toBe('wrong');
	});

	it('marks an illegal move wrong', () => {
		expect(judge(BACK_RANK, 1, uci('a1h8'))).toBe('wrong');
	});

	it('reads castling written as the king taking its rook', () => {
		expect(judge(CASTLES, 1, uci('e1h1'))).toBe('right');
	});

	it('wants the promotion the solution makes', () => {
		expect(judge(UNDERPROMOTES, 1, uci('a7a8n'))).toBe('right');
		expect(judge(UNDERPROMOTES, 1, uci('a7a8q'))).toBe('wrong');
	});

	it('judges later moves of the solution', () => {
		expect(judge(CASTLES, 3, uci('f1f8'))).toBe('solved');
		expect(judge(UNDERPROMOTES, 3, uci('a8c7'))).toBe('solved');
		expect(judge(UNDERPROMOTES, 3, uci('a8b6'))).toBe('wrong');
	});
});

describe('the board', () => {
	it('is the solver’s once the opponent has moved', () => {
		expect(solverOf(BACK_RANK)).toBe('white');
		expect(solverOf({ ...BACK_RANK, fen: '6k1/6pp/8/8/8/8/5PPP/RR4K1 w - - 0 1' as Fen })).toBe(
			'black'
		);
	});

	it('lists the positions through the moves played and a move off the solution', () => {
		expect(lineOf(BACK_RANK, 0)).toEqual([BACK_RANK.fen]);
		const line = lineOf(BACK_RANK, 1, uci('a1a7'));
		expect(line).toHaveLength(3);
		expect(line[2]).toBe('7k/R5pp/8/8/8/8/5PPP/1R4K1 b - - 2 2');
	});
});
