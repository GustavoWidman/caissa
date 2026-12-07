import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
import { page } from '$app/state';
import { planTo, stepTo, type Trail } from './trail.ts';
import { update } from './update.svelte.ts';

/**
 * Every move between the app's screens: a link, a button, a rematch, Back. Each goes through
 * the trail of the entry on show (src/lib/shell/trail.ts), so the browser's history holds the
 * screens the person sees, and Back from any screen reaches the one it opened over however many
 * games or puzzles came between. The trail rides in the entry's `page.state`, kept through a
 * reload.
 */

const pathOf = (url: { readonly pathname: string; readonly search: string }) =>
	url.pathname + url.search;

/** The trail of the entry on show. An entry the app opened on, with none, starts its own. */
export function trail(): Trail {
	return page.state.trail ?? [pathOf(page.url)];
}

/** A move that goes back through the history and then on to a screen, until it lands there. */
export interface Journey {
	/** Where it goes in the end. */
	readonly to: URL;
	/** Whether the step back has started, so a later navigation is the step on. */
	started: boolean;
	/** Settles once it has landed. */
	readonly done: Promise<void>;
}

/** The move under way that goes back through the history, until it lands. */
let going: Promise<void> | null = null;
let journey: Journey | null = null;
/** Settles the step back under way once the router has landed on its entry. */
let landing: (() => void) | null = null;

/** The move under way that goes back and then on, if any, for the root layout to draw as one. */
export const journeyUnderWay = (): Journey | null => journey;

/** Goes `count` entries back through the history, and settles once the router lands there. */
function goBack(count: number): Promise<void> {
	return new Promise((landed) => {
		landing = landed;
		history.go(-count);
	});
}

/** Puts `to` up, pushed over the entry on show or in its place, with the trail it makes. */
async function step(to: URL, then: 'push' | 'replace', reset?: boolean): Promise<void> {
	const replace = then === 'replace';
	const href = pathOf(to) + to.hash;
	if (update.ready) return update.reload(href, { replace });
	await goto(href, {
		replace,
		reset,
		state: { trail: stepTo(trail(), then, pathOf(to)) },
		persistState: true
	});
}

/**
 * Opens the screen at `href`, the way `planTo` says from the trail on show. `replace` puts it
 * in place of the screen on show whatever the plan, as a redirect does; `reset: false` keeps
 * the scroll and focus.
 */
export function go(
	href: string,
	{ replace = false, reset }: { replace?: boolean; reset?: boolean } = {}
): Promise<void> {
	// A second press while the first is still going back would go back twice.
	if (going) return going;
	const to = new URL(href, location.href);
	const plan = replace ? { back: 0, then: 'replace' as const } : planTo(trail(), pathOf(to));
	if (!plan.back) return plan.then ? step(to, plan.then, reset) : Promise.resolve();
	const { back: count, then } = plan;
	const run = async () => {
		await goBack(count);
		if (then) await step(to, then, reset);
	};
	const done = run().finally(() => {
		going = null;
		journey = null;
	});
	going = done;
	journey = then ? { to, started: false, done } : null;
	return done;
}

/**
 * Back from the screen on show: through the history to the screen under it, or, on the
 * entry the app opened on, to `parent` in its place.
 */
export function back(parent: string): void {
	if (trail().length > 1) history.back();
	else void go(parent, { replace: true });
}

/** Changes the address of the entry on show, and nothing else, as the puzzle on the board. */
export function amend(href: string | URL): Promise<void> {
	const url = new URL(href, location.href);
	return goto(url, {
		shallow: true,
		replace: true,
		state: { ...page.state, trail: stepTo(trail(), 'replace', pathOf(url)) },
		persistState: true
	});
}

/**
 * Sends every link of the app through `go`, and follows the router back through the history.
 * Call once, as the root layout starts.
 */
export function followLinks(): void {
	beforeNavigate(({ type, to, willUnload, cancel }) => {
		if (type !== 'link' || willUnload || !to || to.url.origin !== location.origin) return;
		cancel();
		void go(to.url.href);
	});
	afterNavigate(({ type }) => {
		if (type !== 'popstate' || !landing) return;
		const landed = landing;
		landing = null;
		landed();
	});
}
