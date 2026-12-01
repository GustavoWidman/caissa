<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import type { GameRecord } from '#lib/store/index.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import GameRow from '#lib/ui/GameRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Result from '#lib/ui/Result.svelte';
	import { summarize } from '#lib/ui/games.ts';
	import { getStore } from '../store.ts';

	let games = $state<GameRecord[] | null>(null);

	onMount(async () => {
		const store = await getStore();
		games = (await store?.games.list()) ?? [];
	});

	const rows = $derived((games ?? []).map((game) => ({ game, ...summarize(game) })));
</script>

<Page title="Games">
	{#if games && games.length === 0}
		<div class="empty">
			<p>No games yet.</p>
			<Button variant="ghost" size="sm" href={resolve('/play')}>Play a bot</Button>
		</div>
	{:else if games}
		<table class="panel">
			<thead>
				<tr>
					<th scope="col">Opponent</th>
					<th scope="col">Result</th>
					<th scope="col" class="number">Moves</th>
					<th scope="col">Date</th>
					<th scope="col"><span class="visually-hidden">Actions</span></th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.game.id)}
					<tr>
						<td>
							<span class="opponent">
								<Avatar name={row.opponent.name} hue={row.hue} rating={row.rating} size={28} />
								<span class="name">{row.opponent.name}</span>
								{#if row.rating !== undefined}
									<span class="rating tabular">{row.rating}</span>
								{/if}
							</span>
						</td>
						<td><Result outcome={row.outcome} /></td>
						<td class="number tabular">{row.moves}</td>
						<td class="date">{row.date}</td>
						<td class="action">
							{#if row.outcome === 'unfinished'}
								<Button size="sm" href={row.href}>Continue</Button>
							{:else}
								<Button size="sm" variant="ghost" href={row.href}>Review</Button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>

		<ul class="panel list">
			{#each games as game (game.id)}
				<li><GameRow {game} /></li>
			{/each}
		</ul>
	{/if}
</Page>

<style>
	.panel {
		background: var(--surface);
		border-radius: var(--radius-lg);
	}

	.empty {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		color: var(--text-faint);
	}

	.list {
		margin: 0;
		padding: var(--space-1) 0;
		list-style: none;
	}

	.list li + li {
		border-top: 1px solid var(--border);
	}

	table {
		display: none;
		width: 100%;
		border-collapse: separate;
		border-spacing: 0;
		overflow: hidden;
	}

	th {
		height: 2.5rem;
		padding: 0 var(--space-4);
		text-align: left;
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--text-faint);
		border-bottom: 1px solid var(--border);
	}

	td {
		height: 3rem;
		padding: 0 var(--space-4);
		white-space: nowrap;
	}

	tbody tr + tr td {
		border-top: 1px solid var(--border);
	}

	tbody tr {
		transition: background-color var(--dur-fast) var(--ease);
	}

	tbody tr:hover {
		background: var(--surface-2);
	}

	.number {
		text-align: right;
		width: 1%;
	}

	.opponent {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.name {
		font-weight: 600;
	}

	.rating,
	.date {
		color: var(--text-muted);
	}

	.action {
		width: 1%;
		text-align: right;
	}

	@media (min-width: 760px) {
		table {
			display: table;
		}

		.list {
			display: none;
		}
	}
</style>
