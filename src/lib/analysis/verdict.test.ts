import { describe, expect, it } from 'vitest';
import type { MoveClass } from '#lib/review/index.ts';
import { gameVerdict } from './verdict.ts';

const NONE: Record<MoveClass, number> = {
	brilliant: 0,
	great: 0,
	best: 0,
	excellent: 0,
	good: 0,
	book: 0,
	forced: 0,
	inaccuracy: 0,
	mistake: 0,
	miss: 0,
	blunder: 0
};

const reviewed = (accuracy: number, counts: Partial<Record<MoveClass, number>>) => ({
	accuracy: { white: accuracy, black: 50 },
	counts: { white: { ...NONE, ...counts }, black: { ...NONE, blunder: 4 } }
});

describe('gameVerdict', () => {
	it('praises a clean, accurate game', () => {
		expect(gameVerdict(reviewed(94, {}), 'white')).toEqual({
			headline: 'Excellent game!',
			body: 'Clean from start to finish.'
		});
	});

	it('leads to the worst kind of move the student made', () => {
		expect(gameVerdict(reviewed(70, { blunder: 1, mistake: 3 }), 'white').body).toBe(
			'One blunder stands out. Let’s look at it.'
		);
		expect(gameVerdict(reviewed(70, { miss: 2, mistake: 3 }), 'white').body).toBe(
			'You missed 2 chances. Let’s find them.'
		);
		expect(gameVerdict(reviewed(85, { mistake: 2, inaccuracy: 1 }), 'white').body).toBe(
			'Solid play, with 2 mistakes to learn from.'
		);
	});

	it('speaks of the student’s moves, not the opponent’s', () => {
		expect(gameVerdict(reviewed(60, { inaccuracy: 2 }), 'white')).toEqual({
			headline: 'A tough game.',
			body: 'A few inaccuracies, and nothing worse.'
		});
		expect(gameVerdict(reviewed(60, {}), 'black').headline).toBe('A tough game.');
		expect(gameVerdict(reviewed(60, {}), 'black').body).toBe(
			'4 blunders stand out. Let’s look at them.'
		);
	});
});
