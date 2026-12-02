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

interface Flourish {
	readonly component: Component<FlourishProps>;
	readonly enabled: (settings: Settings) => boolean;
}

/** The move classes the board celebrates, each with its own setting. */
const FLOURISHES: Partial<Record<MoveClass, Flourish>> = {
	brilliant: { component: Brilliant, enabled: (s) => s.celebrateBrilliant }
};

/** The flourish to play when a move of this class first shows its badge, if any. */
export function flourishFor(
	moveClass: MoveClass | null,
	settings: Settings
): Component<FlourishProps> | null {
	const flourish = moveClass ? FLOURISHES[moveClass] : undefined;
	return flourish?.enabled(settings) ? flourish.component : null;
}
