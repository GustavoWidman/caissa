import { describe, expect, it } from 'vitest';
import type { Fen, SquareName } from '#lib/chess/types.ts';
import { DEFAULT_SETTINGS } from '#lib/store/defaults.ts';
import type { Settings } from '#lib/store/index.ts';
import { ANIMATION_MS } from '../motion.ts';
import { FlourishCue, type Showing } from './cue.ts';
import { flourishFor, flourishTiming } from './index.ts';

const settings = (patch: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...patch });

describe('flourishFor', () => {
	it('celebrates a brilliant move by default', () => {
		expect(flourishFor('brilliant', settings(), false)).not.toBeNull();
	});

	it('leaves every other class alone', () => {
		expect(flourishFor('great', settings(), false)).toBeNull();
		expect(flourishFor('blunder', settings(), false)).toBeNull();
		expect(flourishFor(null, settings(), false)).toBeNull();
	});

	it('plays none with its setting off, with animation off, or with reduced motion', () => {
		expect(flourishFor('brilliant', settings({ celebrateBrilliant: false }), false)).toBeNull();
		expect(flourishFor('brilliant', settings({ animation: 'off' }), false)).toBeNull();
		expect(flourishFor('brilliant', settings(), true)).toBeNull();
	});
});

describe('flourishTiming', () => {
	it('starts after the piece slide of the animation setting', () => {
		const timing = flourishTiming('brilliant', settings({ animation: 'slow' }), false);
		expect(timing?.slideMs).toBe(ANIMATION_MS.slow);
		expect(timing?.durationMs).toBeGreaterThan(0);
		expect(timing?.durationMs).toBeLessThan(1_000);
	});

	it('is null when no flourish plays', () => {
		expect(flourishTiming('brilliant', settings({ animation: 'off' }), false)).toBeNull();
	});
});

describe('FlourishCue', () => {
	const after = '5rQk/6pp/7N/8/8/8/1qr2PPP/6K1 b - - 1 1' as Fen;
	const move: [SquareName, SquareName] = ['d5', 'g8'];
	const brilliant: Showing = {
		fen: after,
		lastMove: move,
		moveClass: 'brilliant',
		orientation: 'white'
	};
	const before: Showing = {
		fen: '5r1k/6pp/7N/3Q4/8/8/1qr2PPP/6K1 w - - 0 1' as Fen,
		lastMove: null,
		moveClass: null,
		orientation: 'white'
	};
	const start = { kind: 'start', square: 'g8' } as const;
	const stop = { kind: 'stop' } as const;

	it('starts at once when the pieces are at rest', () => {
		expect(new FlourishCue('white').next(brilliant, true, true)).toEqual(start);
	});

	it('waits for the pieces to come to rest, then starts once', () => {
		const cue = new FlourishCue('white');
		expect(cue.next(brilliant, true, false)).toEqual(stop);
		expect(cue.waiting).toBe(true);
		expect(cue.next(brilliant, true, false)).toBeNull();
		expect(cue.next(brilliant, true, true)).toEqual(start);
		expect(cue.waiting).toBe(false);
		expect(cue.next(brilliant, true, true)).toBeNull();
	});

	it('plays once per badge, not on every redraw', () => {
		const cue = new FlourishCue('white');
		cue.next(brilliant, true, true);
		expect(cue.next(brilliant, true, true)).toBeNull();
		expect(cue.next(brilliant, false, true)).toBeNull();
	});

	it('plays again when the badge shows again', () => {
		const cue = new FlourishCue('white');
		cue.next(brilliant, true, true);
		expect(cue.next(before, true, true)).toEqual(stop);
		expect(cue.next(brilliant, true, false)).toEqual(stop);
		expect(cue.next(brilliant, true, true)).toEqual(start);
	});

	it('never starts for a badge the board has already moved past', () => {
		const cue = new FlourishCue('white');
		cue.next(brilliant, true, false);
		expect(cue.next(before, true, false)).toEqual(stop);
		expect(cue.next(before, true, true)).toBeNull();
	});

	it('drops a start the settings turn off while it waits', () => {
		const cue = new FlourishCue('white');
		cue.next(brilliant, true, false);
		expect(cue.next(brilliant, false, true)).toBeNull();
		expect(cue.next(brilliant, true, true)).toBeNull();
	});

	it('stops for a badge without a flourish', () => {
		expect(new FlourishCue('white').next(brilliant, false, true)).toEqual(stop);
	});

	it('stops a flourish in flight on a flip, and starts one still waiting', () => {
		const black = { ...brilliant, orientation: 'black' } as const;
		const flipping = new FlourishCue('white');
		flipping.next(brilliant, true, true);
		expect(flipping.next(black, true, true)).toEqual(stop);
		expect(flipping.next(black, true, true)).toBeNull();
		const waiting = new FlourishCue('white');
		waiting.next(brilliant, true, false);
		expect(waiting.next(black, true, true)).toEqual(start);
	});
});
