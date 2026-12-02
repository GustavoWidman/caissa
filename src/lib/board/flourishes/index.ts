import type { Component } from 'svelte';
import type { Color, SquareName } from '#lib/chess/types.ts';
import type { MoveClass } from '#lib/review/index.ts';
import type { Settings } from '#lib/store/index.ts';
import Brilliant from './Brilliant.svelte';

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
}

/** The move classes the board celebrates, each with its own setting. */
const FLOURISHES: Partial<
	Record<MoveClass, Flourish & { readonly enabled: (settings: Settings) => boolean }>
> = {
	brilliant: {
		component: Brilliant,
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
