import { describe, expect, it } from 'vitest';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import { START_FEN, replay } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import { reviewGame } from '#lib/review/index.ts';
import { cp, evaluation, line } from '#lib/review/fixtures.ts';
import { accuracyOf } from './accuracy.ts';

describe('accuracyOf', () => {
	it('matches the accuracy of a full review', async () => {
		const moves = 'e2e4 e7e5 g1f3 f7f6 f3e5 f6e5 d1h5'.split(' ') as Uci[];
		const scores = [20, 30, 25, 40, 150, 120, 300, 280];
		const evals = replay(START_FEN, moves).map((fen, i) =>
			evaluation(fen, line(cp(scores[i]!), moves[i] ?? ''), line(cp(scores[i]! - 60), 'a2a3'))
		);
		const review = reviewGame({ startFen: START_FEN, moves, evals, book: await loadOpeningBook() });
		expect(accuracyOf(START_FEN, moves, evals)).toEqual(review.accuracy);
	});
});
