import { describe, expect, it } from 'vitest';
import type { Evaluation, Fen, Score, Uci } from '#lib/chess/types.ts';
import { STEADY_CP, steadyLines } from './steady.ts';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' as Fen;
const cp = (n: number): Score => ({ kind: 'cp', cp: n });

function evaluation(depth: number, lines: [string, Score][], fen = START): Evaluation {
	return {
		fen,
		depth,
		score: lines[0]![1],
		lines: lines.map(([move, score]) => ({ score, pv: [move as Uci], depth }))
	};
}

const order = (e: Evaluation) => e.lines.map((l) => l.pv[0]);

describe('steadyLines', () => {
	it('keeps the order shown when the engine swaps two near-equal lines', () => {
		const shown = evaluation(10, [
			['e2e4', cp(30)],
			['d2d4', cp(25)],
			['g1f3', cp(20)]
		]);
		const next = evaluation(11, [
			['d2d4', cp(32)],
			['e2e4', cp(28)],
			['g1f3', cp(18)]
		]);
		const steady = steadyLines(shown, next);
		expect(order(steady)).toEqual(['e2e4', 'd2d4', 'g1f3']);
		expect(steady.depth).toBe(11);
		expect(steady.lines[0]!.score).toEqual(cp(28));
	});

	it('takes the engine’s order for a real change', () => {
		const shown = evaluation(10, [
			['e2e4', cp(30)],
			['d2d4', cp(25)]
		]);
		const next = evaluation(14, [
			['d2d4', cp(30 + STEADY_CP + 40)],
			['e2e4', cp(30)]
		]);
		expect(order(steadyLines(shown, next))).toEqual(['d2d4', 'e2e4']);
	});

	it('takes the engine’s order for a mate, a new line or another position', () => {
		const shown = evaluation(10, [
			['e2e4', cp(30)],
			['d2d4', cp(25)]
		]);
		const mate = evaluation(12, [
			['d2d4', { kind: 'mate', winner: 'white', moves: 3 }],
			['e2e4', cp(30)]
		]);
		expect(order(steadyLines(shown, mate))).toEqual(['d2d4', 'e2e4']);
		const fresh = evaluation(12, [
			['c2c4', cp(31)],
			['e2e4', cp(30)]
		]);
		expect(order(steadyLines(shown, fresh))).toEqual(['c2c4', 'e2e4']);
		const elsewhere = evaluation(
			12,
			[
				['d2d4', cp(31)],
				['e2e4', cp(30)]
			],
			'8/8/8/8/8/8/8/K6k w - - 0 1' as Fen
		);
		expect(order(steadyLines(shown, elsewhere))).toEqual(['d2d4', 'e2e4']);
		expect(steadyLines(null, fresh)).toBe(fresh);
	});
});
