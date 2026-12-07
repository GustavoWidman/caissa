import { on } from 'svelte/events';

/**
 * How long a button marked `data-repeat` is held before it repeats its click, and how often it
 * then does, in milliseconds.
 */
export const REPEAT_MS = { after: 400, every: 100 } as const;

/**
 * Makes every button marked `data-repeat`, such as a step through the moves, repeat its click
 * while it is held, until the returned function is called. A press let go sooner is one click;
 * one that repeated sends no click of its own when let go.
 */
export function watchHeldButtons(): () => void {
	let held: {
		button: HTMLButtonElement;
		timer?: ReturnType<typeof setTimeout>;
		repeated: boolean;
	} | null = null;
	/** Set while a repeat clicks the button, which the click guard lets through. */
	let repeating = false;

	const repeat = () => {
		if (!held || held.button.disabled || !held.button.isConnected) return stop();
		held.repeated = true;
		repeating = true;
		held.button.click();
		repeating = false;
		held.timer = setTimeout(repeat, REPEAT_MS.every);
	};

	function stop() {
		clearTimeout(held?.timer);
		if (held) held.timer = undefined;
	}

	const stops = [
		on(
			document,
			'pointerdown',
			(event) => {
				stop();
				held = null;
				const button = (event.target as Element).closest?.<HTMLButtonElement>(
					'button[data-repeat]'
				);
				if (!button || button.disabled || event.button !== 0) return;
				held = { button, repeated: false, timer: setTimeout(repeat, REPEAT_MS.after) };
			},
			{ capture: true }
		),
		on(document, 'pointerup', stop, { capture: true }),
		on(document, 'pointercancel', stop, { capture: true }),
		on(
			document,
			'click',
			(event) => {
				if (repeating || !held?.repeated) return;
				if (held.button.contains(event.target as Node)) {
					event.preventDefault();
					event.stopPropagation();
				}
				held = null;
			},
			{ capture: true }
		)
	];
	return () => {
		stop();
		stops.forEach((stop) => stop());
	};
}
