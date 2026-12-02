<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { GameRecord } from '#lib/store/index.ts';
	import Avatar from './Avatar.svelte';
	import Button from './Button.svelte';
	import Result from './Result.svelte';
	import { summarize } from './games.ts';

	interface Props {
		game: GameRecord;
		/** The player's accuracy, once the game has a review. */
		accuracy?: number;
		/** After the main button, such as a download button. */
		extra?: Snippet;
	}

	let { game, accuracy, extra }: Props = $props();

	const row = $derived(summarize(game));
</script>

<article class="game">
	<Avatar name={row.opponent.name} hue={row.hue} rating={row.rating} size={32} />
	<div class="who">
		<span class="line">
			<span class="name">
				{row.opponent.name}
				{#if row.rating !== undefined}<span class="rating tabular">{row.rating}</span>{/if}
			</span>
			<span class="date">{row.date}</span>
		</span>
		<span class="line meta">
			<Result outcome={row.outcome} />
			<span class="tabular">{row.moves} {row.moves === 1 ? 'move' : 'moves'}</span>
			{#if accuracy !== undefined}
				<span class="accuracy tabular" title="Your accuracy">{accuracy.toFixed(1)}</span>
			{/if}
		</span>
	</div>
	{#if row.outcome === 'unfinished'}
		<Button size="sm" href={row.href}>Continue</Button>
	{:else}
		<Button size="sm" variant="ghost" href={row.href}>Review</Button>
	{/if}
	{#if extra}{@render extra()}{/if}
</article>

<style>
	.game {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 3.5rem;
		padding: var(--space-2) var(--space-4);
	}

	.who {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.line {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		min-width: 0;
		white-space: nowrap;
	}

	.name {
		flex: 1;
		min-width: 0;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.rating {
		margin-left: var(--space-1);
		color: var(--text-muted);
		font-weight: 400;
	}

	.date,
	.meta {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.date {
		flex: none;
	}

	.meta {
		align-items: center;
	}

	.meta :global(.result) {
		color: var(--text-muted);
	}

	.accuracy {
		margin-left: auto;
		color: var(--text-muted);
		font-weight: 600;
	}

	@media (max-width: 400px) {
		.game {
			gap: var(--space-2);
			padding-inline: var(--space-3);
		}
	}
</style>
