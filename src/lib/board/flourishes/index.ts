import type { Component } from 'svelte';
import type { Color, SquareName } from '#lib/chess/types.ts';
import type { MoveClass } from '#lib/review/index.ts';
import type { Settings } from '#lib/store/index.ts';
import { ANIMATION_MS } from '../motion.ts';
import Brilliant, { DURATION_MS as BRILLIANT_MS } from './Brilliant.svelte';

/**
 * What a flourish is given. It plays once over the whole board, ends on the move's badge,
 * and calls `ondone` when the board's own badge can show again.
 */
export interface FlourishProps {
	/** The square the move landed on, which carries its badge. */
	square: SquareName;
	orientation: Color;
	/** How long to wait before starting, so a piece still sliding into place lands first. */
	delayMs: number;
	ondone: () => void;
}

export interface Flourish {
	readonly component: Component<FlourishProps>;
	/** From its start to the board's own badge taking over. */
	readonly durationMs: number;
}

/** When a flourish runs: after the moved piece has slid into place, for its own length. */
export interface FlourishTiming {
	readonly slideMs: number;
	readonly durationMs: number;
}

/** The move classes the board celebrates, each with its own setting. */
const FLOURISHES: Partial<
	Record<MoveClass, Flourish & { readonly enabled: (settings: Settings) => boolean }>
> = {
	brilliant: {
		component: Brilliant,
		durationMs: BRILLIANT_MS,
		enabled: (s) => s.celebrateBrilliant
	}
};

/**
 * The flourish the board plays when a move of this class first shows its badge. None plays
 * with its setting off, with animation off, or when the system asks for reduced motion.
 */
export function flourishFor(
	moveClass: MoveClass | null,
	settings: Settings,
	reducedMotion: boolean
): Flourish | null {
	if (!moveClass || reducedMotion || settings.animation === 'off') return null;
	const flourish = FLOURISHES[moveClass];
	return flourish?.enabled(settings) ? flourish : null;
}

/** When the flourish for a move of this class runs, as `flourishFor` decides; null for none. */
export function flourishTiming(
	moveClass: MoveClass | null,
	settings: Settings,
	reducedMotion: boolean
): FlourishTiming | null {
	const flourish = flourishFor(moveClass, settings, reducedMotion);
	return flourish
		? { slideMs: ANIMATION_MS[settings.animation], durationMs: flourish.durationMs }
		: null;
}
