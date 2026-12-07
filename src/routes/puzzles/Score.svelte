<!--
	@component
	The puzzle rating, with what the latest puzzle did to it.
-->
<script lang="ts" module>
	/** A rating change with its sign, a true minus for a loss. */
	export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
</script>

<script lang="ts">
	import { Tween } from 'svelte/motion';
	import { scale } from 'svelte/transition';
	import Icon from '#lib/ui/Icon.svelte';
	import { duration, easeIn, easeOut } from '#lib/ui/motion.ts';
	import Tally from '#lib/ui/Tally.svelte';

	interface Props {
		/** Null until the store has answered. */
		rating: number | null;
		/** The change, or null while there is none to show. */
		change?: number | null;
		size?: 'md' | 'lg';
		/** Marks the figure as the puzzle rating with the puzzles' icon, where no caption names it. */
		icon?: boolean;
	}

	let { rating, change = null, size = 'md', icon = false }: Props = $props();

	/** The change counts up from nought as it comes in, as the rating counts to its new value. */
	const counted = new Tween(0, { duration: () => duration('data'), easing: easeOut });
	$effect.pre(() => {
		if (change === null) void counted.set(0, { duration: 0 });
		else void counted.set(change);
	});
</script>

<div class="score {size}">
	{#if icon}<span class="icon" aria-hidden="true"><Icon name="puzzle" size={18} /></span>{/if}
	<span class="rating tabular" aria-label={rating === null ? undefined : `Puzzle rating ${rating}`}>
		<Tally value={rating} />
	</span>
	{#if change !== null}
		<span
			class="change tabular"
			class:up={change > 0}
			class:down={change < 0}
			in:scale={{ start: 0.8, duration: duration('base'), easing: easeOut }}
			out:scale={{ start: 0.8, duration: duration('fast'), easing: easeIn }}
		>
			{signed(Math.round(counted.current))}
		</span>
	{/if}
</div>

<style>
	.score {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
	}

	.icon {
		display: flex;
		align-self: center;
		color: var(--text-muted);
	}

	.rating {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-none);
	}

	.lg .rating {
		font-size: var(--text-2xl);
	}

	/* What the latest puzzle did, a chip in the colour of the way it went. */
	.change {
		align-self: center;
		padding: var(--space-half) var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--surface-3);
		color: var(--text-muted);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-snug);
	}

	.change.up {
		background: var(--primary-soft);
		color: var(--primary-text);
	}

	.change.down {
		background: var(--danger-soft);
		color: var(--danger-text);
	}
</style>
