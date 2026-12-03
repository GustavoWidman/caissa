import { describe, expect, it } from 'vitest';
import { START_DEVIATION, START_RATING } from '#lib/store/glicko.ts';
import { played, puzzleAt } from './fixtures.ts';
import type { PuzzleId } from './index.ts';
import { puzzleRating, ratingChange, streakOf } from './rating.ts';

describe('puzzleRating', () => {
	it('starts at 1500 before any result', () => {
		expect(puzzleRating([])).toEqual({
			rating: START_RATING,
			deviation: START_DEVIATION,
			history: []
		});
		const open = played(puzzleAt('a', 1500), null, 1);
		expect(puzzleRating([open]).rating).toBe(START_RATING);
	});

	it('rises for a solve, more for a harder puzzle, and falls for a fail', () => {
		const easy = puzzleRating([played(puzzleAt('a', 1200), true, 1)]).rating;
		const hard = puzzleRating([played(puzzleAt('a', 1900), true, 1)]).rating;
		const failed = puzzleRating([played(puzzleAt('a', 1500), false, 1)]);
		expect(easy).toBeGreaterThan(START_RATING);
		expect(hard).toBeGreaterThan(easy);
		expect(failed.rating).toBeLessThan(START_RATING);
		expect(failed.deviation).toBeLessThan(START_DEVIATION);
	});

	it('moves less against a puzzle whose own rating is less certain', () => {
		const settled = puzzleRating([played({ ...puzzleAt('a', 1700), deviation: 60 }, true, 1)]);
		const unsure = puzzleRating([played({ ...puzzleAt('a', 1700), deviation: 300 }, true, 1)]);
		expect(settled.rating).toBeGreaterThan(unsure.rating);
	});

	it('settles: a run of results shrinks the deviation and each change', () => {
		const records = Array.from({ length: 40 }, (_, i) =>
			played(puzzleAt(`p${i}`, 1500), i % 2 === 0, i + 1)
		);
		const rating = puzzleRating(records);
		expect(rating.deviation).toBeLessThan(80);
		expect(Math.abs(ratingChange(rating, 'p39' as PuzzleId)!)).toBeLessThan(15);
		expect(Math.abs(ratingChange(rating, 'p0' as PuzzleId)!)).toBeGreaterThan(100);
	});

	it('replays results in the order they were settled, and skips erased ones', () => {
		const first = played(puzzleAt('a', 1500), true, 5, { createdAt: 9 });
		const second = played(puzzleAt('b', 1500), false, 7, { createdAt: 1 });
		const erased = played(puzzleAt('c', 2500), true, 6, { deleted: true });
		const rating = puzzleRating([second, erased, first]);
		expect(rating.history.map((p) => p.id)).toEqual(['a', 'b']);
		expect(rating).toEqual(puzzleRating([first, second]));
	});

	it('gives each puzzle’s change in whole points', () => {
		const rating = puzzleRating([
			played(puzzleAt('a', 1500), true, 1),
			played(puzzleAt('b', 1500), false, 2)
		]);
		const [a, b] = rating.history;
		expect(ratingChange(rating, 'a' as PuzzleId)).toBe(Math.round(a!.rating) - START_RATING);
		expect(ratingChange(rating, 'b' as PuzzleId)).toBe(
			Math.round(b!.rating) - Math.round(a!.rating)
		);
		expect(ratingChange(rating, 'open' as PuzzleId)).toBeNull();
	});
});

describe('streakOf', () => {
	it('counts the wins since the last fail', () => {
		const at = (wins: boolean[]) =>
			puzzleRating(wins.map((win, i) => played(puzzleAt(`p${i}`, 1500), win, i + 1)));
		expect(streakOf(at([]))).toBe(0);
		expect(streakOf(at([true, true]))).toBe(2);
		expect(streakOf(at([true, false, true, true, true]))).toBe(3);
		expect(streakOf(at([true, true, false]))).toBe(0);
	});
});
