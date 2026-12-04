<!--
	@component
	The streak of puzzles solved in a row, and a tile for each of the latest results.
-->
<script lang="ts">
	import type { PuzzleRecord } from '#lib/store/index.ts';
	import Icon from '#lib/ui/Icon.svelte';

	interface Props {
		/** Every puzzle dealt, newest first. */
		records: readonly PuzzleRecord[];
		/** Wins in a row, counted back from the latest result. */
		streak: number;
	}

	let { records, streak }: Props = $props();

	/** The latest results, oldest first. */
	const recent = $derived(
		records
			.filter((r) => r.result)
			.slice(0, 10)
			.reverse()
	);
</script>

<div class="results">
	{#if streak > 1}<span class="streak tabular">{streak} in a row</span>{/if}
	<ol class="recent" aria-label="Latest puzzles">
		{#each recent as r (r.puzzle.id)}
			<li
				class:win={r.result?.win}
				title="{r.result?.win ? 'Solved' : 'Failed'}, rated {r.puzzle.rating}"
			>
				<Icon name={r.result?.win ? 'check' : 'close'} size={14} />
				<span class="visually-hidden">{r.result?.win ? 'Solved' : 'Failed'}</span>
			</li>
		{/each}
	</ol>
</div>

<style>
	.results {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
		min-height: 1.5rem;
	}

	.streak {
		flex: none;
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.recent {
		display: flex;
		gap: 3px;
		min-width: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		overflow: hidden;
	}

	.recent li {
		--icon-stroke: 2.75;
		flex: none;
		display: grid;
		place-items: center;
		width: 1.5rem;
		height: 1.5rem;
		border-radius: var(--radius-sm);
		background: var(--danger-soft);
		color: var(--danger-text);
	}

	.recent li.win {
		background: var(--primary-soft);
		color: var(--primary-text);
	}
</style>
