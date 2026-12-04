import { cubicIn, cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';

/**
 * The app's durations in milliseconds, for Svelte transitions, tweens and scripts: the same as
 * the `--dur-*` tokens in src/app.css, which style sheets use.
 */
export const DURATIONS = { fast: 120, base: 160, slow: 220, data: 450 } as const;

/** A duration by name, or 0 while the system asks for reduced motion. */
export function duration(name: keyof typeof DURATIONS): number {
	return prefersReducedMotion.current ? 0 : DURATIONS[name];
}

/** The curve of an enter or a state change, close to `--ease-out`. */
export const easeOut = cubicOut;
/** The curve of an exit, close to `--ease-in`. */
export const easeIn = cubicIn;
