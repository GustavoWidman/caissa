<!--
	@component
	The puzzle rating, with what the latest puzzle did to it.
-->
<script lang="ts" module>
	/** A rating change with its sign, a true minus for a loss. */
	export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
</script>

<script lang="ts">
	interface Props {
		rating: number;
		/** The change, or null while there is none to show. */
		change?: number | null;
		size?: 'md' | 'lg';
	}

	let { rating, change = null, size = 'md' }: Props = $props();
</script>

<div class="score {size}">
	<span class="rating tabular" aria-label="Puzzle rating {rating}">{rating}</span>
	{#if change !== null}
		<span class="change tabular" class:up={change > 0} class:down={change < 0}>
			{signed(change)}
		</span>
	{/if}
</div>

<style>
	.score {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
	}

	.rating {
		font-size: var(--text-xl);
		font-weight: var(--weight-bold);
		line-height: var(--leading-none);
	}

	.lg .rating {
		font-size: var(--text-2xl);
	}

	.change {
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		color: var(--text-muted);
	}

	.change.up {
		color: var(--primary-text);
	}

	.change.down {
		color: var(--danger);
	}
</style>
