import { describe, expect, it } from 'vitest';
import type { OpeningBook } from '#lib/chess/openings.ts';
import type { Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import { cp, evaluation, fen, line } from '#lib/review/fixtures.ts';
import { judgeRetry, verdictOf } from './retry.ts';

const NO_BOOK: OpeningBook = {
	opening: () => undefined,
	isBook: () => false,
	continuations: () => []
};

// The cached lines score Qxd8+ and Nxe5; any other move needs a search.
const POSITION = fen('3qk3/8/8/4p3/8/5N2/8/3QK3 w - - 0 1');
const BEFORE = evaluation(POSITION, line(cp(900), 'd1d8 e8d8'), line(cp(50), 'f3e5 d8d1'));

function retry(uci: string, evaluate: (fen: Fen) => Promise<Evaluation>) {
	return judgeRetry({
		fenBefore: POSITION,
		uci: uci as Uci,
		before: BEFORE,
		previous: undefined,
		book: NO_BOOK,
		evaluate
	});
}

const never = () => Promise.reject(new Error('searched'));

describe('judgeRetry', () => {
	it('recognises the best move without a search', async () => {
		expect(verdictOf(await retry('d1d8', never))).toBe('best');
	});

	it('scores a move from the cached second line without a search', async () => {
		const judgement = await retry('f3e5', never);
		expect(judgement.loss).toBeGreaterThan(0.2);
		expect(verdictOf(judgement)).toBe('miss');
	});

	it('evaluates any other move on the spot', async () => {
		const searched: Fen[] = [];
		const judgement = await retry('e1e2', async (position) => {
			searched.push(position);
			return { fen: position, depth: 18, score: cp(750), lines: [] };
		});
		expect(searched).toEqual([fen('3qk3/8/8/4p3/8/5N2/4K3/3Q4 b - - 1 1')]);
		expect(verdictOf(judgement)).toBe('good');
	});
});
