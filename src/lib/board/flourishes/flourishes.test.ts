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
	const before = '5r1k/6pp/7N/3Q4/8/8/1qr2PPP/6K1 w - - 0 1' as Fen;
	const after = '5rQk/6pp/7N/8/8/8/1qr2PPP/6K1 b - - 1 1' as Fen;
	const move: [SquareName, SquareName] = ['d5', 'g8'];
	const brilliant: Showing = {
		fen: after,
		lastMove: move,
		moveClass: 'brilliant',
		orientation: 'white'
	};
	const start = () => new FlourishCue({ fen: before, orientation: 'white' });

	it('starts once the moved piece has slid into place', () => {
		const cue = start();
		expect(cue.next(brilliant, true, 220, 1_000)).toEqual({
			kind: 'start',
			square: 'g8',
			delayMs: 220
		});
	});

	it('starts at once for a badge that comes after the slide', () => {
		const cue = start();
		cue.next({ ...brilliant, moveClass: null }, true, 220, 1_000);
		expect(cue.next(brilliant, true, 220, 1_500)).toEqual({
			kind: 'start',
			square: 'g8',
			delayMs: 0
		});
	});

	it('waits for what is left of the slide', () => {
		const cue = start();
		cue.next({ ...brilliant, moveClass: null }, true, 220, 1_000);
		expect(cue.next(brilliant, true, 220, 1_100)).toMatchObject({ delayMs: 120 });
	});

	it('starts without a wait for the position the board first shows', () => {
		const cue = new FlourishCue({ fen: after, orientation: 'white' });
		expect(cue.next(brilliant, true, 220, 1_000)).toMatchObject({ kind: 'start', delayMs: 0 });
	});

	it('plays once per badge, not on every redraw', () => {
		const cue = start();
		cue.next(brilliant, true, 220, 1_000);
		expect(cue.next(brilliant, true, 220, 1_050)).toBeNull();
		expect(cue.next(brilliant, false, 220, 1_100)).toBeNull();
	});

	it('plays again when the badge shows again', () => {
		const cue = start();
		cue.next(brilliant, true, 220, 1_000);
		expect(
			cue.next({ ...brilliant, fen: before, lastMove: null, moveClass: null }, true, 220, 2_000)
		).toEqual({
			kind: 'stop'
		});
		expect(cue.next(brilliant, true, 220, 3_000)).toMatchObject({ kind: 'start' });
	});

	it('stops for a badge without a flourish, and on a flip', () => {
		const cue = start();
		expect(cue.next(brilliant, false, 220, 1_000)).toEqual({ kind: 'stop' });
		const flipping = start();
		flipping.next(brilliant, true, 220, 1_000);
		expect(flipping.next({ ...brilliant, orientation: 'black' }, true, 220, 1_100)).toEqual({
			kind: 'stop'
		});
	});
});
