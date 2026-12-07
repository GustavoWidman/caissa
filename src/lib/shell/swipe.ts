import type { Navigation } from '$app/navigation';
import { on } from 'svelte/events';
import { screenBack } from '#lib/ui/back.svelte.ts';
import { DURATIONS, easeOut } from '#lib/ui/motion.ts';

/**
 * The swipe back from the left edge of a pushed screen, for the home screen app, where iOS
 * offers none. Safari swipes back itself, so a page in the browser is left to it.
 *
 * The swipe takes the step back as soon as it moves sideways, in a view transition the root
 * layout runs as `swipe`, whose frames the finger then sets: the screen follows the finger and
 * the one beneath shows through. Let go past a third of the way, or flicked right, the screen
 * slides the rest of the way off; otherwise it slides back, and the app steps forward again
 * under it before it shows.
 */

/** How far from the left edge a finger starts a swipe, in CSS pixels. */
const EDGE_PX = 20;
/** How far a finger moves before the swipe tells a sideways move from a scroll. */
const SLOP_PX = 10;
/** The share of the screen's width past which a swipe let go goes back. */
const COMMIT = 1 / 3;
/** The speed of a flick, in CSS pixels per millisecond, that decides by itself. */
const FLICK = 0.5;
/** How far back a finger's speed is measured, in milliseconds. */
const SPEED_MS = 100;
/** How long a swipe let go waits for its step back to start, which a screen may refuse. */
const NAVIGATION_MS = 1000;

/** A finger that came down at the edge, through to the screen settling where it left it. */
interface Swipe {
	readonly id: number;
	readonly x: number;
	readonly y: number;
	/** `watching` until the finger has moved far enough to tell a swipe from a scroll. */
	phase: 'watching' | 'moving' | 'settling';
	/** How far the screen has gone, from 0 in place to 1 off the right edge. */
	progress: number;
	/** The finger's recent positions, for its speed when it lifts. */
	samples: { x: number; t: number }[];
	release: 'back' | 'stay' | null;
	/** How the step back was made, which says how to undo it. */
	type: Navigation['type'] | null;
	transition: ViewTransition | null;
	/** The transition's animations, which the swipe holds and sets. */
	animations: Animation[];
	/** Stops listening to the finger. */
	stop: () => void;
}

let swipe: Swipe | null = null;
/** Called once the app has stepped forward again under a swipe let go short. */
let restored: (() => void) | null = null;

function drop(s: Swipe) {
	s.stop();
	if (swipe === s) swipe = null;
}

const standalone = () =>
	matchMedia('(display-mode: standalone)').matches ||
	(navigator as Navigator & { standalone?: boolean }).standalone === true;

function startable(event: TouchEvent): boolean {
	if (event.touches.length !== 1 || event.touches[0]!.clientX > EDGE_PX) return false;
	if (!screenBack.go || !standalone() || !matchMedia('(max-width: 759px)').matches) return false;
	if (!document.startViewTransition || document.documentElement.dataset.navigation) return false;
	if (document.querySelector('dialog[open]')) return false;
	// A board keeps its presses, as a piece dragged off its edge.
	return !(event.target as Element).closest?.('.board-frame');
}

/** The finger's speed rightwards over its last moments, in CSS pixels per millisecond. */
function speed({ samples }: Swipe): number {
	const last = samples.at(-1)!;
	const first = samples.find((s) => last.t - s.t <= SPEED_MS) ?? last;
	return last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
}

/** Draws the screens where the swipe has them. */
function draw(s: Swipe) {
	for (const animation of s.animations) {
		const { duration } = animation.effect!.getComputedTiming();
		animation.currentTime = Number(duration) * s.progress;
	}
}

/** Slides the screen from where the finger left it to the end its release chose. */
function settle(s: Swipe) {
	s.phase = 'settling';
	const from = s.progress;
	const to = s.release === 'back' ? 1 : 0;
	const ms = Math.max(DURATIONS.fast, DURATIONS.slow * Math.abs(to - from));
	const start = performance.now();
	const frame = (now: number) => {
		const t = Math.min(1, Math.max(0, (now - start) / ms));
		s.progress = from + (to - from) * easeOut(t);
		draw(s);
		if (t < 1) requestAnimationFrame(frame);
		else void finish(s);
	};
	requestAnimationFrame(frame);
}

async function finish(s: Swipe) {
	if (s.release === 'stay')
		// The step back is undone under the screen, still drawn in place, before it shows.
		await new Promise<void>((done) => {
			restored = done;
			if (s.type === 'popstate') history.forward();
			else history.back();
		});
	restored = null;
	s.transition?.skipTransition();
	drop(s);
}

function move(s: Swipe, event: TouchEvent) {
	const touch = [...event.touches].find((t) => t.identifier === s.id);
	if (!touch || s.phase === 'settling') return;
	const dx = touch.clientX - s.x;
	const dy = touch.clientY - s.y;
	if (s.phase === 'watching') {
		if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return;
		if (dx <= Math.abs(dy)) return drop(s);
		s.phase = 'moving';
		screenBack.go?.();
	}
	event.preventDefault();
	s.progress = Math.min(1, Math.max(0, dx / innerWidth));
	const t = event.timeStamp;
	s.samples = [...s.samples.filter((p) => t - p.t <= SPEED_MS), { x: touch.clientX, t }];
	draw(s);
}

function end(s: Swipe, event: TouchEvent) {
	if ([...event.touches].some((t) => t.identifier === s.id)) return;
	if (s.phase === 'watching') return drop(s);
	if (s.phase !== 'moving') return;
	const v = event.type === 'touchcancel' ? -Infinity : speed(s);
	s.release = v > FLICK || (v > -FLICK && s.progress > COMMIT) ? 'back' : 'stay';
	// Until the screen beneath has rendered, the release waits for it.
	if (s.animations.length) settle(s);
	else
		setTimeout(() => {
			if (!s.transition) drop(s);
		}, NAVIGATION_MS);
}

/**
 * How the root layout draws a navigation: `swipe` for the step back a swipe took, which the
 * finger then moves; `restore` for the step forward again under a swipe let go short, drawn by
 * none; null for any other.
 */
export function swipeMotion(navigation: Navigation): 'swipe' | 'restore' | null {
	const done = restored;
	if (done) {
		void navigation.complete
			// The screen's first frame, before it shows in place of the swipe's picture of it.
			.then(() => new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next))))
			.finally(done);
		return 'restore';
	}
	if (swipe?.phase !== 'moving' || swipe.type) return null;
	swipe.type = navigation.type;
	return 'swipe';
}

/** Hands the swipe the view transition of its step back, whose frames the finger then sets. */
export function followSwipe(transition: ViewTransition) {
	const s = swipe;
	if (!s) return;
	s.transition = transition;
	transition.ready.then(
		() => {
			s.animations = document
				.getAnimations()
				.filter((a) =>
					(a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition')
				);
			draw(s);
			if (s.release) settle(s);
		},
		() => drop(s)
	);
}

/** Watches for a swipe back from the left edge, until the returned function is called. */
export function watchSwipeBack(): () => void {
	return on(
		document,
		'touchstart',
		(event) => {
			if (swipe || !startable(event)) return;
			const { identifier, clientX, clientY } = event.touches[0]!;
			// The finger's later events go to the element it came down on, even once the step back
			// has taken that element off the page, where they no longer reach the document.
			const target = event.target!;
			const s: Swipe = {
				id: identifier,
				x: clientX,
				y: clientY,
				phase: 'watching',
				progress: 0,
				samples: [{ x: clientX, t: event.timeStamp }],
				release: null,
				type: null,
				transition: null,
				animations: [],
				stop: () => stops.forEach((stop) => stop())
			};
			const stops = [
				on(target, 'touchmove', (e) => move(s, e as TouchEvent), { passive: false }),
				on(target, 'touchend', (e) => end(s, e as TouchEvent)),
				on(target, 'touchcancel', (e) => end(s, e as TouchEvent))
			];
			swipe = s;
		},
		{ capture: true, passive: true }
	);
}
