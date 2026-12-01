<script lang="ts">
	import type { GameRecord } from '#lib/store/index.ts';
	import Avatar from './Avatar.svelte';
	import Button from './Button.svelte';
	import Result from './Result.svelte';
	import { summarize } from './games.ts';

	interface Props {
		game: GameRecord;
	}

	let { game }: Props = $props();

	const row = $derived(summarize(game));
</script>

<article class="game">
	<Avatar name={row.opponent.name} hue={row.hue} rating={row.rating} size={32} />
	<div class="who">
		<span class="name">
			{row.opponent.name}
			{#if row.rating !== undefined}<span class="rating tabular">{row.rating}</span>{/if}
		</span>
		<span class="meta">
			<Result outcome={row.outcome} />
			<span class="tabular">{row.moves} {row.moves === 1 ? 'move' : 'moves'}</span>
			<span>{row.date}</span>
		</span>
	</div>
	{#if row.outcome === 'unfinished'}
		<Button size="sm" href={row.href}>Continue</Button>
	{:else}
		<Button size="sm" variant="ghost" href={row.href}>Review</Button>
	{/if}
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

	.name {
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.rating {
		margin-left: var(--space-1);
		color: var(--text-muted);
		font-weight: 400;
	}

	.meta {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--text-faint);
		font-size: var(--text-sm);
		white-space: nowrap;
		overflow: hidden;
	}

	.meta :global(.result) {
		color: var(--text-muted);
	}
</style>
