import type { Settings } from '#lib/store/index.ts';

/** How long a moved piece slides into place at each animation setting. */
export const ANIMATION_MS: Readonly<Record<Settings['animation'], number>> = {
	off: 0,
	fast: 120,
	normal: 220,
	slow: 380
};
