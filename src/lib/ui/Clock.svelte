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
</script>

<span class="clock tabular {color}" class:running class:low role="timer">
	{formatClock(ms)}
</span>

<style>
	.clock {
		display: inline-flex;
		align-items: center;
		justify-content: flex-end;
		min-width: 5.5rem;
		height: 2.5rem;
		padding: 0 var(--space-3);
		border-radius: var(--radius-md);
		font-size: var(--text-xl);
		font-weight: var(--weight-medium);
		background: var(--surface-3);
		color: var(--text-muted);
		transition:
			background-color var(--dur) var(--ease),
			color var(--dur) var(--ease);
	}

	.running {
		background: var(--clock-active);
		color: var(--on-clock-active);
	}

	.low {
		color: var(--clock-low);
	}
</style>
