<script lang="ts">
	import type { Color } from '#lib/chess/types.ts';
	import { formatClock } from './format.ts';

	interface Props {
		ms: number;
		/** The side whose time this is, for its colours. */
		color: Color;
		running?: boolean;
		/** At or below this many milliseconds the clock shows low time. */
		lowMs?: number;
	}

	let { ms, color, running = false, lowMs = 20_000 }: Props = $props();

	const low = $derived(ms <= lowMs);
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
		padding: 0 0.75rem;
		border-radius: var(--radius-sm);
		font-size: 1.375rem;
		font-weight: 700;
		letter-spacing: -0.01em;
		background: var(--surface-3);
		color: var(--text-faint);
		transition:
			background-color var(--dur) var(--ease),
			color var(--dur) var(--ease);
	}

	.white.running {
		background: #f6f5f1;
		color: #22201d;
	}

	.black.running {
		background: #141311;
		color: #f3f1ec;
		box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.12);
	}

	.low {
		color: var(--danger);
	}

	.low.running {
		background: #e0473d;
		color: #fff;
		animation: pulse 1s ease-in-out infinite;
	}

	@keyframes pulse {
		50% {
			background: #c0342b;
		}
	}
</style>
