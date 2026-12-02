import { describe, expect, it } from 'vitest';
import type { Score } from '#lib/chess/types.ts';
import { ENTER_CP, LEAVE_CP, nextMood, type MoodInput, type MoodState } from './mood.ts';

const base: MoodInput = {
	botColor: 'black',
	result: null,
	score: null,
	yourMove: null,
	check: null
};
const cp = (value: number): Score => ({ kind: 'cp', cp: value });

/** Feeds scores from White's side, one after another, and returns each mood. */
function run(scores: readonly (Score | null)[], input: Partial<MoodInput> = {}) {
	let state: MoodState | null = null;
	return scores.map((score) => (state = nextMood(state, { ...base, ...input, score })).mood);
}

describe('nextMood', () => {
	it('starts neutral and reads the score from the bot side', () => {
		expect(run([null])).toEqual(['neutral']);
		expect(run([cp(-ENTER_CP)])).toEqual(['smug']);
		expect(run([cp(ENTER_CP)])).toEqual(['worried']);
		expect(run([cp(ENTER_CP)], { botColor: 'white' })).toEqual(['smug']);
	});

	it('keeps a mood until the score falls back past the lower line', () => {
		const hover = [ENTER_CP, ENTER_CP - 10, LEAVE_CP, ENTER_CP - 5, LEAVE_CP - 1].map((v) =>
			cp(-v)
		);
		expect(run(hover)).toEqual(['smug', 'smug', 'smug', 'smug', 'neutral']);
		expect(run([cp(ENTER_CP - 1), cp(-(ENTER_CP - 1))])).toEqual(['neutral', 'neutral']);
	});

	it('keeps the standing while a new position waits for its score', () => {
		expect(run([cp(-300), null, null, cp(0)])).toEqual(['smug', 'smug', 'smug', 'neutral']);
	});

	it('treats a mate as beyond any score', () => {
		const mate = (winner: 'white' | 'black'): Score => ({ kind: 'mate', winner, moves: 3 });
		expect(run([mate('black')])).toEqual(['smug']);
		expect(run([mate('white')])).toEqual(['worried']);
	});

	it('reacts to your last move and to a check on its king, over the standing', () => {
		const ahead: MoodState = { mood: 'smug', standing: 'ahead' };
		expect(nextMood(ahead, { ...base, yourMove: 'brilliant' }).mood).toBe('surprised');
		expect(nextMood(ahead, { ...base, yourMove: 'great' }).mood).toBe('surprised');
		expect(nextMood(null, { ...base, yourMove: 'blunder' }).mood).toBe('pleased');
		expect(nextMood(null, { ...base, yourMove: 'mistake' }).mood).toBe('pleased');
		expect(nextMood(ahead, { ...base, check: 'black' }).mood).toBe('worried');
		expect(nextMood(ahead, { ...base, check: 'white' }).mood).toBe('smug');
		expect(nextMood(ahead, { ...base, yourMove: 'best' }).mood).toBe('smug');
		const after = nextMood(ahead, { ...base, yourMove: 'blunder' });
		expect(after.standing).toBe('ahead');
		expect(nextMood(after, base).mood).toBe('smug');
	});

	it('ends pleased when it wins, beaten when it loses, neutral on a draw', () => {
		const over = (winner: 'white' | 'black' | null, termination = 'checkmate') =>
			nextMood(null, {
				...base,
				check: 'white',
				result: { winner, termination } as MoodInput['result']
			}).mood;
		expect(over('black')).toBe('pleased');
		expect(over('white')).toBe('beaten');
		expect(over(null, 'stalemate')).toBe('neutral');
		expect(over(null, 'aborted')).toBe('neutral');
	});
});
