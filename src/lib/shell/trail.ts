import { routeOf, screenOf, type Screen } from './screens.ts';

/**
 * The app's entries in the browser's history, from the first up to the one on show, each as its
 * path and query. Every entry keeps its own trail, so Back, Forward and a reload each find the
 * trail of the entry they land on.
 */
export type Trail = readonly string[];

/**
 * How to reach a screen from a trail: how many entries to go back through the history, then
 * whether to push the screen over the entry landed on, put it in that entry's place, or stop
 * there, the screen already on show.
 */
export interface Plan {
	readonly back: number;
	readonly then: 'push' | 'replace' | null;
}

const urlOf = (href: string) => new URL(href, 'https://caissa.invalid');

function screenAt(href: string): Screen | null {
	const url = urlOf(href);
	const route = routeOf(url.pathname);
	return route === null ? null : screenOf(route, url);
}

/** Whether `href` asks for `entry` as it was left: its path, with no query of its own. */
function asksFor(href: string, entry: string): boolean {
	const url = urlOf(href);
	return !url.search && url.pathname === urlOf(entry).pathname;
}

/**
 * The plan that reaches `href` from `trail`, so the history holds one entry for each screen on
 * the way from a tab's own screen to the one on show:
 *
 * - A tab's own screen goes back to the first entry, and takes its place unless it is that one.
 * - A screen in the trail is gone back to. A screen of the same kind takes its place, as a
 *   rematch's game does the last game's, and so does a step of the same screen.
 * - A screen whose parent is in the trail goes just past it: pushed over it if it is on show,
 *   else in place of the entry after it, as a new game's in place of the bot's options.
 * - Any other screen is pushed over the one on show, which it returns to.
 *
 * A path with no query asks for its screen as it was left, so it matches an entry further back
 * whatever that entry's query.
 */
export function planTo(trail: Trail, href: string): Plan {
	const to = screenAt(href);
	const n = trail.length - 1;
	if (!to) return { back: 0, then: 'push' };
	if (to.depth === 0) return { back: n, then: trail[0] === href ? null : 'replace' };
	for (let k = n; k >= 0; k--) {
		const at = screenAt(trail[k]!);
		if (!at) continue;
		if (at.key === to.key) {
			const same = trail[k] === href || (k < n && asksFor(href, trail[k]!));
			return { back: n - k, then: same ? null : 'replace' };
		}
		if (to.up.includes(at.key))
			return k === n ? { back: 0, then: 'push' } : { back: n - k - 1, then: 'replace' };
	}
	return { back: 0, then: 'push' };
}

/** The trail of the entry a plan's step lands on: `trail` with `href` pushed on or put last. */
export function stepTo(trail: Trail, then: 'push' | 'replace', href: string): Trail {
	return then === 'push' ? [...trail, href] : [...trail.slice(0, -1), href];
}
