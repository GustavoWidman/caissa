import { describe, expect, it } from 'vitest';
import type { Uci } from '#lib/chess/types.ts';
import type { CoachNote } from '#lib/coach/index.ts';
import { transition, type GameEvent, type Phase } from './phase.ts';

const note: CoachNote = { tone: 'alarm', headline: 'Blunder.', body: '', shapes: [] };
const human: Phase = { kind: 'human' };
const bot: Phase = { kind: 'bot' };
const coach: Phase = { kind: 'coach', note, move: 'e2e4' as Uci, moveClass: 'blunder' };
const over: Phase = { kind: 'over', result: { winner: 'white', termination: 'checkmate' } };
const mate = { winner: 'white', termination: 'checkmate' } as const;

describe('transition', () => {
	it('hands the turn to the bot after a human move in a bot game', () => {
		expect(transition(human, { type: 'humanMoved', outcome: null, reply: 'bot' })).toEqual(bot);
	});

	it('keeps a human to move in a game between two people', () => {
		expect(transition(human, { type: 'humanMoved', outcome: null, reply: null })).toEqual(human);
	});

	it('ends the game when a move ends it', () => {
		expect(transition(human, { type: 'humanMoved', outcome: mate, reply: 'bot' })).toEqual({
			kind: 'over',
			result: mate
		});
		expect(transition(bot, { type: 'botMoved', outcome: mate })).toEqual({
			kind: 'over',
			result: mate
		});
	});

	it('gives the turn back after the bot moves', () => {
		expect(transition(bot, { type: 'botMoved', outcome: null })).toEqual(human);
	});

	it('pauses on a coach flag and resumes either way', () => {
		const flagged = transition(bot, {
			type: 'coachFlagged',
			note,
			move: 'e2e4' as Uci,
			moveClass: 'blunder'
		});
		expect(flagged).toEqual(coach);
		expect(transition(flagged, { type: 'retry' })).toEqual(human);
		expect(transition(flagged, { type: 'continue' })).toEqual(bot);
	});

	it('scores resignation, timeout, agreement and abort', () => {
		expect(transition(human, { type: 'resign', color: 'white' })).toEqual({
			kind: 'over',
			result: { winner: 'black', termination: 'resignation' }
		});
		expect(transition(bot, { type: 'timeout', color: 'black', opponentCanWin: true })).toEqual({
			kind: 'over',
			result: { winner: 'white', termination: 'timeout' }
		});
		expect(transition(bot, { type: 'timeout', color: 'black', opponentCanWin: false })).toEqual({
			kind: 'over',
			result: { winner: null, termination: 'timeout' }
		});
		expect(transition(human, { type: 'drawAgreed' })).toEqual({
			kind: 'over',
			result: { winner: null, termination: 'agreement' }
		});
		expect(transition(coach, { type: 'abort' })).toEqual({
			kind: 'over',
			result: { winner: null, termination: 'aborted' }
		});
	});

	it('waits for a remote player and takes their move', () => {
		const remote: Phase = { kind: 'remote' };
		expect(transition(human, { type: 'humanMoved', outcome: null, reply: 'remote' })).toEqual(
			remote
		);
		expect(transition(remote, { type: 'remoteMoved', outcome: null })).toEqual(human);
		expect(transition(remote, { type: 'remoteMoved', outcome: mate })).toEqual({
			kind: 'over',
			result: mate
		});
		expect(transition(human, { type: 'takeback', remote: true })).toEqual(remote);
		expect(transition(remote, { type: 'abandoned', winner: 'black' })).toEqual({
			kind: 'over',
			result: { winner: 'black', termination: 'abandoned' }
		});
		expect(transition(human, { type: 'failed' })).toEqual({
			kind: 'over',
			result: { winner: null, termination: 'error' }
		});
		expect(transition(remote, { type: 'botMoved', outcome: null })).toBe(remote);
	});

	it.each<[Phase, GameEvent]>([
		[human, { type: 'botMoved', outcome: null }],
		[bot, { type: 'humanMoved', outcome: null, reply: 'bot' }],
		[human, { type: 'continue' }],
		[coach, { type: 'botMoved', outcome: null }],
		[coach, { type: 'takeback' }],
		[over, { type: 'resign', color: 'white' }],
		[over, { type: 'humanMoved', outcome: null, reply: null }]
	])('ignores an event the phase does not accept', (phase, event) => {
		expect(transition(phase, event)).toBe(phase);
	});
});
