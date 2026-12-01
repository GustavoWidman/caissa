import { describe, expect, it } from 'vitest';
import type { OpeningBook } from '#lib/chess/openings.ts';
import { START_FEN, epdOf, replay } from '#lib/chess/position.ts';
import type { EngineLine, Uci } from '#lib/chess/types.ts';
import { moveAccuracy, performanceOf } from './accuracy.ts';
import { cp, evaluation, line, mate } from './fixtures.ts';
import { reviewGame } from './index.ts';

const KINGS_PAWN = { eco: 'C20', name: "King's Pawn Game" };

/** A book that knows the positions after 1.e4 and 1.e4 e5. */
function bookOf(moves: readonly Uci[]): OpeningBook {
	const known = new Set(replay(START_FEN, moves.slice(0, 2)).slice(1).map(epdOf));
	return {
		isBook: (fen) => known.has(epdOf(fen)),
		opening: (fen) => (known.has(epdOf(fen)) ? KINGS_PAWN : undefined),
		continuations: () => []
	};
}

/** Reviews a game from the start with one list of engine lines per position. */
function review(moves: string[], lines: EngineLine[][], student?: 'white' | 'black') {
	const ucis = moves as Uci[];
	const fens = replay(START_FEN, ucis);
	const evals = fens.map((fen, i) => evaluation(fen, ...lines[i]!));
	return reviewGame({ startFen: START_FEN, moves: ucis, evals, book: bookOf(ucis), student });
}

const opening = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4'];
const openingLines = [
	[line(cp(30), 'e2e4')],
	[line(cp(30), 'e7e5')],
	[line(cp(30), 'd1h5')],
	[line(cp(0), 'b8c6')],
	[line(cp(0), 'f1c4')],
	[line(cp(0), 'g7g6 h5f3'), line(mate('white', 1), 'g8f6 h5f7')]
];

const careful = review([...opening, 'g7g6'], [...openingLines, [line(cp(0), 'h5f3')]]);
const scholar = review(
	[...opening, 'g8f6', 'h5f7'],
	[...openingLines, [line(mate('white', 1), 'h5f7')], [line(mate('white', 0), '')]],
	'white'
);

describe('accuracy', () => {
	it('is near 100 for a move that loses nothing and falls with the loss', () => {
		expect(moveAccuracy(0)).toBeCloseTo(100, 2);
		expect(moveAccuracy(10)).toBeLessThan(moveAccuracy(5));
		expect(moveAccuracy(100)).toBe(0);
	});

	it('scores a game of best moves near 100', () => {
		expect(careful.accuracy.white).toBeGreaterThan(99);
		expect(careful.accuracy.black).toBeGreaterThan(99);
	});

	it('drops for the side that blunders', () => {
		expect(scholar.accuracy.black).toBeLessThan(careful.accuracy.black - 20);
		expect(scholar.accuracy.white).toBeGreaterThan(99);
	});

	it('estimates a rating that rises with accuracy', () => {
		const ratings = [0, 35, 50, 72.5, 88, 97, 100].map(performanceOf);
		expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
		expect(new Set(ratings).size).toBe(ratings.length);
		expect(scholar.performance.black).toBeLessThan(scholar.performance.white);
	});
});

describe('game review', () => {
	it('judges, names and explains every move', () => {
		expect(scholar.plies.map((ply) => [ply.san, ply.judgement.class])).toEqual([
			['e4', 'book'],
			['e5', 'book'],
			['Qh5', 'best'],
			['Nc6', 'best'],
			['Bc4', 'best'],
			['Nf6', 'blunder'],
			['Qxf7#', 'best']
		]);
		expect(scholar.plies[5]!.note.headline).toBe('Blunder. Black allows mate.');
	});

	it('counts the classes per side', () => {
		expect(scholar.counts.black).toMatchObject({ book: 1, best: 1, blunder: 1, mistake: 0 });
		expect(scholar.counts.white).toMatchObject({ book: 1, best: 3, blunder: 0 });
	});

	it('names the deepest opening reached', () => {
		expect(scholar.opening).toEqual(KINGS_PAWN);
	});

	it('puts the biggest swing first among the key moments', () => {
		expect(scholar.keyMoments).toEqual([5]);
		expect(careful.keyMoments).toEqual([]);
	});

	it('reviews only the moves that have an evaluation after them', () => {
		const ucis = opening as Uci[];
		const evals = replay(START_FEN, ucis)
			.slice(0, 3)
			.map((fen, i) => evaluation(fen, ...openingLines[i]!));
		const partial = reviewGame({ startFen: START_FEN, moves: ucis, evals, book: bookOf(ucis) });
		expect(partial.plies).toHaveLength(2);
	});
});
