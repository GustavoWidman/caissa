import { describe, expect, it } from 'vitest';
import { START_FEN, replay } from '#lib/chess/position.ts';
import type { Color, Evaluation, Fen, Score, Uci } from '#lib/chess/types.ts';
import type { MoveClass, MoveJudgement } from '#lib/review/index.ts';
import { botById } from './roster.ts';
import { QUIET_PLIES, momentAfter, speechAfter, speechFor, type SpeechState } from './speech.ts';

const felix = botById('felix')!;
const cp = (value: number): Score => ({ kind: 'cp', cp: value });
const judged = (cls: MoveClass): MoveJudgement => ({ class: cls, loss: 0, best: null });

/** A game of `moves` with the bot on `botColor`, judgements by move index and scores by ply. */
function state(
	moves: string[],
	botColor: Color,
	judgements: Record<number, MoveClass> = {},
	scores: Record<number, number> = {}
): SpeechState {
	const fens = replay(START_FEN, moves as Uci[]);
	const evaluations = new Map<Fen, Evaluation>(
		Object.entries(scores).map(([ply, value]) => {
			const fen = fens[Number(ply)]!;
			return [fen, { fen, depth: 12, score: cp(value), lines: [] }];
		})
	);
	return {
		bot: felix,
		botColor,
		fens,
		judgements: new Map(Object.entries(judgements).map(([i, c]) => [Number(i), judged(c)])),
		evaluations
	};
}

describe('momentAfter', () => {
	it('says nothing before the first move or after a quiet one', () => {
		expect(momentAfter(state([], 'black'))).toBeNull();
		expect(momentAfter(state(['e2e4'], 'black', { 0: 'best' }, { 0: 20, 1: 30 }))).toBeNull();
	});

	it('tells whose blunder it was', () => {
		expect(momentAfter(state(['e2e4'], 'black', { 0: 'blunder' }))).toBe('yourBlunder');
		expect(momentAfter(state(['e2e4'], 'white', { 0: 'blunder' }))).toBe('myBlunder');
	});

	it('praises the player’s brilliant and great moves, not its own', () => {
		expect(momentAfter(state(['e2e4'], 'black', { 0: 'brilliant' }))).toBe('yourBrilliant');
		expect(momentAfter(state(['e2e4'], 'black', { 0: 'great' }))).toBe('yourBrilliant');
		expect(momentAfter(state(['e2e4'], 'white', { 0: 'great' }))).toBeNull();
	});

	it('speaks up once when its lead crosses into winning or losing big', () => {
		expect(momentAfter(state(['e2e4'], 'white', {}, { 0: 200, 1: 700 }))).toBe('winning');
		expect(momentAfter(state(['e2e4'], 'white', {}, { 0: 700, 1: 750 }))).toBeNull();
		expect(momentAfter(state(['e2e4'], 'black', {}, { 0: 200, 1: 700 }))).toBe('losing');
		expect(momentAfter(state(['e2e4'], 'black', {}, { 0: 700, 1: 800 }))).toBeNull();
	});

	it('announces its own checks', () => {
		const moves = ['e2e4', 'd7d5', 'f1b5'];
		expect(momentAfter(state(moves, 'white'))).toBe('check');
		expect(momentAfter(state(moves, 'black'))).toBeNull();
	});

	it('lets a blunder outrank a check', () => {
		expect(momentAfter(state(['e2e4', 'd7d5', 'f1b5'], 'white', { 2: 'blunder' }))).toBe(
			'myBlunder'
		);
	});

	it('stays quiet once the game is over', () => {
		const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
		expect(momentAfter(state(mate, 'black', { 3: 'best' }))).toBeNull();
	});
});

describe('speechAfter', () => {
	it('picks the bot’s line for the moment', () => {
		expect(speechAfter(state(['e2e4'], 'black', { 0: 'blunder' }))).toEqual({
			moment: 'yourBlunder',
			line: felix.lines.yourBlunder[0]
		});
	});

	it('varies between a moment’s lines by move', () => {
		const pip = botById('pip')!;
		const lines = new Set(
			[
				['e2e4', 'd7d5', 'f1b5'],
				['e2e4', 'd7d5', 'g1f3', 'e7e6', 'f1b5']
			].map((moves) => speechAfter({ ...state(moves, 'white'), bot: pip })?.line)
		);
		expect(lines).toEqual(new Set(pip.lines.check));
	});
});

describe('speechFor', () => {
	const check = state(['e2e4', 'd7d5', 'f1b5'], 'white');

	it('speaks when the bot has not spoken yet', () => {
		expect(speechFor(check, null)?.moment).toBe('check');
	});

	it('keeps quiet for a few plies after its last line', () => {
		expect(speechFor(check, 3 - QUIET_PLIES + 1)).toBeNull();
		expect(speechFor(check, 3 - QUIET_PLIES)?.moment).toBe('check');
	});

	it('says nothing when the moment does not call for it, however long it has been quiet', () => {
		expect(speechFor(state(['e2e4'], 'black'), null)).toBeNull();
	});
});
