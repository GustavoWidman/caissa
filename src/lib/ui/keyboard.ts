import { on } from 'svelte/events';

/**
 * Keeps `--keyboard` on the root at how much of the screen's foot the on-screen keyboard covers.
 * iOS leaves the layout viewport alone for its keyboard and shrinks the visual viewport instead,
 * so a box fixed to the foot stays under the keyboard unless it rises by this much.
 *
 * What lies below the visual viewport is covered. A pinch zoom shrinks the visual viewport too,
 * but iOS shrinks `innerHeight` with it, so a zoom alone covers nothing.
 */
export function watchKeyboard(): () => void {
	const viewport = window.visualViewport;
	if (!viewport) return () => undefined;
	const root = document.documentElement;
	const measure = () => {
		const covered = Math.round(innerHeight - viewport.offsetTop - viewport.height);
		if (covered > 0) root.style.setProperty('--keyboard', `${covered}px`);
		else root.style.removeProperty('--keyboard');
	};
	measure();
	const stops = [on(viewport, 'resize', measure), on(viewport, 'scroll', measure)];
	return () => {
		for (const stop of stops) stop();
		root.style.removeProperty('--keyboard');
	};
}
