<!--
	@component
	A player's time: a box in the side's colour, white for White and dark for Black, whichever
	is to move. The running clock shows a dial whose hand steps with the seconds, and its digits
	at full strength; the other's sit back. Low time turns the running box red.
-->
<script lang="ts">
	import type { Color } from '#lib/chess/types.ts';
	import { formatClock } from './format.ts';

	interface Props {
		ms: number;
		/** The side whose time this is. */
		color: Color;
		running?: boolean;
		/** At or below this many milliseconds a running clock shows low time. */
		lowMs?: number;
	}

	let { ms, color, running = false, lowMs = 20_000 }: Props = $props();

	const low = $derived(running && ms <= lowMs);
	/** The dial's hand steps a quarter turn each time a second goes, with the digits. */
	const turn = $derived(-Math.floor(ms / 1000) * 90);
</script>

<span class="clock {color}" class:running class:low role="timer">
	<!-- The hand is an <svg> of its own: a browser runs a turn of a whole <svg> off the main
	thread, and one of a shape inside an <svg> on it. -->
	<span class="dial" aria-hidden="true">
		<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.25" /></svg>
		<svg class="hand" viewBox="0 0 20 20" style:rotate="{turn}deg"><path d="M10 10V5.5" /></svg>
	</span>
	<span class="digits">{formatClock(ms)}</span>
</span>

<style>
	/*
	 * The box's colour is its side's and never changes with the turn, so passing the turn only
	 * brings the digits forward and starts the dial, in one frame: no frame crosses a grey.
	 */
	.clock {
		display: inline-flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
		min-width: 5.75rem;
		height: 2rem;
		padding: 0 0.375rem;
		border-radius: var(--radius-sm);
		font-family: var(--font-display);
		font-size: 1.5rem;
		font-weight: var(--weight-bold);
		font-variant-numeric: tabular-nums;
		line-height: var(--leading-none);
		letter-spacing: -0.01em;
	}

	.white {
		--ink: var(--on-clock-white);
		background: var(--clock-white);
		box-shadow: inset 0 0 0 1px var(--clock-white-edge);
	}

	.black {
		--ink: var(--on-clock-black);
		background: var(--clock-black);
		box-shadow: inset 0 0 0 1px var(--clock-black-edge);
	}

	.white {
		color: var(--on-clock-white-idle);
	}

	.black {
		color: var(--on-clock-black-idle);
	}

	.running {
		color: var(--ink);
	}

	.low {
		--ink: var(--on-clock-low);
		background: var(--clock-low);
		box-shadow: none;
	}

	.digits {
		margin-left: auto;
	}

	.dial {
		position: relative;
		flex: none;
		width: 1rem;
		height: 1rem;
		opacity: 0;
		transition: opacity var(--dur-fast) var(--ease-out);
	}

	.dial svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}

	.running .dial {
		opacity: 1;
	}

	.hand {
		transition: rotate var(--dur-fast) var(--ease-out);
	}
</style>
