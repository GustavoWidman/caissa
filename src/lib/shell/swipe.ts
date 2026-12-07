import { on } from 'svelte/events';
import { screenBack } from '#lib/ui/back.svelte.ts';
import { DURATIONS, duration, easeOut } from '#lib/ui/motion.ts';

/**
 * The swipe back from the left edge of a pushed screen, for the home screen app, where iOS
 * offers none. Safari swipes back itself, so a page in the browser is left to it.
 *
 * While the finger moves, the app stays on the screen: a view transition that changes nothing,
 * run as `swipe`, draws a picture of the screen where the finger has it, over a plain shade, and
 * the screen itself goes on live and untouched beneath. Let go short, the picture slides back and
 * the transition ends on the screen as it is. Only a swipe let go past a third of the way, or
 * flicked right, steps back, which the root layout draws as `swipe-back`: the slide back, from
 * where the finger left the screen.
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
	/**
	 * `watching` until the finger has moved far enough to tell a swipe from a scroll, `moving`
	 * while it drags the screen, `settling` once let go, and `leaving` once let go far enough to
	 * step back, until the step back starts.
	 */
	phase: 'watching' | 'moving' | 'settling' | 'leaving';
	/** How far the screen has gone, from 0 in place to 1 off the right edge. */
	progress: number;
	/** The finger's recent positions, for its speed when it lifts. */
	samples: { x: number; t: number }[];
	/** The transition that draws the screen where the finger has it. */
	transition: ViewTransition | null;
	/** The transition's animations, which the swipe holds and sets. */
	animations: Animation[];
	/** Stops listening to the finger. */
	stop: () => void;
}

let swipe: Swipe | null = null;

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

/** Puts the picture of the screen up, for the finger to move. */
function pick(s: Swipe) {
	const root = document.documentElement;
	root.dataset.navigation = 'swipe';
	const transition = document.startViewTransition(() => undefined);
	s.transition = transition;
	transition.ready.then(
		() => {
			s.animations = document
				.getAnimations()
				.filter((a) =>
					(a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition')
				);
			draw(s);
		},
		() => undefined
	);
	// It ends once the swipe has put the screen back, or as the step back or any other
	// navigation takes over from it, which leaves that one's motion in place.
	void transition.finished.finally(() => {
		if (root.dataset.navigation === 'swipe') delete root.dataset.navigation;
		drop(s);
	});
}

/** Draws the picture of the screen where the swipe has it. */
function draw(s: Swipe) {
	for (const animation of s.animations) {
		const { duration } = animation.effect!.getComputedTiming();
		animation.currentTime = Number(duration) * s.progress;
	}
}

/** Slides the picture of the screen back into place, and ends on the screen itself. */
function putBack(s: Swipe) {
	s.phase = 'settling';
	const from = s.progress;
	const ms = Math.max(DURATIONS.fast, DURATIONS.slow * from);
	const start = performance.now();
	const frame = (now: number) => {
		if (swipe !== s) return;
		const t = Math.min(1, Math.max(0, (now - start) / ms));
		s.progress = from * (1 - easeOut(t));
		draw(s);
		if (t < 1) requestAnimationFrame(frame);
		else s.transition?.skipTransition();
	};
	requestAnimationFrame(frame);
}

/**
 * Steps back. The picture holds where the finger left it until the step back takes over, or
 * slides back if the screen refuses to go, or puts up a dialog instead.
 */
function leave(s: Swipe) {
	s.phase = 'leaving';
	screenBack.go?.();
	const start = performance.now();
	const wait = (now: number) => {
		if (swipe !== s || s.phase !== 'leaving') return;
		if (now - start > NAVIGATION_MS || document.querySelector('dialog[open]')) return putBack(s);
		requestAnimationFrame(wait);
	};
	requestAnimationFrame(wait);
}

function move(s: Swipe, event: TouchEvent) {
	const touch = [...event.touches].find((t) => t.identifier === s.id);
	if (!touch || (s.phase !== 'watching' && s.phase !== 'moving')) return;
	const dx = touch.clientX - s.x;
	const dy = touch.clientY - s.y;
	if (s.phase === 'watching') {
		if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return;
		if (dx <= Math.abs(dy)) return drop(s);
		s.phase = 'moving';
		pick(s);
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
	if (v > FLICK || (v > -FLICK && s.progress > COMMIT)) leave(s);
	else putBack(s);
}

/**
 * How the root layout draws a navigation: `swipe-back` for the step back of a swipe let go,
 * from where the finger left the screen, as `--swipe-from` and `--swipe-ms` on the root say;
 * null for any other.
 */
export function swipeMotion(): 'swipe-back' | null {
	const s = swipe;
	if (s?.phase !== 'leaving') return null;
	const style = document.documentElement.style;
	style.setProperty('--swipe-from', String(s.progress));
	style.setProperty('--swipe-ms', `${duration('slow') * (1 - s.progress)}ms`);
	drop(s);
	return 'swipe-back';
}

/** Watches for a swipe back from the left edge, until the returned function is called. */
export function watchSwipeBack(): () => void {
	return on(
		document,
		'touchstart',
		(event) => {
			if (swipe || !startable(event)) return;
			const { identifier, clientX, clientY } = event.touches[0]!;
			const target = event.target!;
			const s: Swipe = {
				id: identifier,
				x: clientX,
				y: clientY,
				phase: 'watching',
				progress: 0,
				samples: [{ x: clientX, t: event.timeStamp }],
				transition: null,
				animations: [],
				stop: () => stops.forEach((stop) => stop())
			};
			// The finger's later events go to the element it came down on.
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
