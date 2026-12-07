import { cubicIn, cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import type { TransitionConfig } from 'svelte/transition';

/**
 * The app's durations in milliseconds, for Svelte transitions, tweens and scripts: the same as
 * the `--dur-*` tokens in src/app.css, which style sheets use.
 */
export const DURATIONS = { fast: 150, base: 200, slow: 300, data: 400, exit: 100 } as const;

/** A duration by name, or 0 while the system asks for reduced motion. */
export function duration(name: keyof typeof DURATIONS): number {
	return prefersReducedMotion.current ? 0 : DURATIONS[name];
}

/** The curve of an enter or a state change, close to `--ease-out`. */
export const easeOut = cubicOut;
/** The curve of an exit, close to `--ease-in`. */
export const easeIn = cubicIn;

/**
 * Takes where `elements` are now, and returns what to call once a change has moved them: each
 * then glides from its old place to its new one over `--dur`, rather than jumping there.
 */
export function glide(elements: Iterable<Element>): () => void {
	const before = [...elements].map((element) => ({
		element,
		top: element.getBoundingClientRect().top
	}));
	return () => {
		const ms = duration('base');
		if (!ms) return;
		const easing = getComputedStyle(document.documentElement).getPropertyValue('--ease-out');
		for (const { element, top } of before) {
			const by = top - element.getBoundingClientRect().top;
			if (Math.abs(by) < 1) continue;
			element.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], {
				duration: ms,
				easing: easing.trim() || 'ease-out'
			});
		}
	};
}

/**
 * A Svelte outro for content that leaves the flow: it lifts out of the layout at once, so what
 * follows closes up behind it, and fades out where it was. Its offset parent holds it in place.
 */
export function leave(node: HTMLElement): TransitionConfig {
	const { offsetTop, offsetLeft, offsetWidth } = node;
	Object.assign(node.style, {
		position: 'absolute',
		top: `${offsetTop}px`,
		left: `${offsetLeft}px`,
		width: `${offsetWidth}px`,
		margin: '0'
	});
	return { duration: duration('fast'), easing: easeIn, css: (t) => `opacity: ${t}` };
}
