<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import type { GameRecord } from '#lib/store/index.ts';
	import Button from '#lib/ui/Button.svelte';
	import GameRow from '#lib/ui/GameRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import { getStore } from '../store.ts';

	let games = $state<GameRecord[] | null>(null);

	onMount(async () => {
		const store = await getStore();
		games = (await store?.games.list()) ?? [];
	});
</script>

<Page title="Games">
	{#if games && games.length === 0}
		<div class="empty card">
			<p>No games yet. Every game you play is saved here.</p>
			<Button variant="primary" href={resolve('/play')} icon="pawn">Play a bot</Button>
		</div>
	{:else if games}
		<ul class="card">
			{#each games as game (game.id)}
				<li><GameRow {game} /></li>
			{/each}
		</ul>
	{/if}
</Page>

<style>
	ul {
		margin: 0;
		padding: var(--space-1) 0;
		list-style: none;
	}

	li + li {
		border-top: 1px solid var(--border);
	}

	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-10) var(--space-5);
		text-align: center;
		color: var(--text-muted);
	}
</style>
