import type { Settings } from '#lib/store/index.ts';

/**
 * How long a moved piece slides into place at each animation setting: the same time at any
 * distance, eased in and out.
 */
export const ANIMATION_MS: Readonly<Record<Settings['animation'], number>> = {
	off: 0,
	fast: 100,
	normal: 180,
	slow: 300
};
