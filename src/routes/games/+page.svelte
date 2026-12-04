<script lang="ts">
	import { fade } from 'svelte/transition';
	import { duration, easeOut } from '#lib/ui/motion.ts';
	import { resolve } from '$app/paths';
	import { downloadPgn } from '#lib/analysis/files.ts';
	import { CAISSA_FACE } from '#lib/bots/faces.ts';
	import type { GameRecord } from '#lib/store/index.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import GameRow from '#lib/ui/GameRow.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import PushedPage from '#lib/ui/PushedPage.svelte';
	import Result from '#lib/ui/Result.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { summarize } from '#lib/ui/games.ts';
	import { library } from '../library.svelte.ts';
	import { accuracies } from '../accuracy.svelte.ts';

	const games = $derived(library.games);
	const accuracy = $derived(accuracies.byGame);
	$effect(() => {
		if (games) void accuracies.read(games);
	});

	const analyse = (game: GameRecord) =>
		`${resolve('/analysis')}?game=${game.id}&ply=${game.moves.length}`;

	const rows = $derived((games ?? []).map((game) => ({ game, ...summarize(game) })));
</script>

<PushedPage title="Games" parent={resolve('/')}>
	{#if !games}
		<ul class="card list loading" aria-hidden="true">
			{#each { length: 3 }, i (i)}
				<li class="placeholder">
					<Skeleton circle height="var(--row-media)" />
					<span class="lines">
						<Skeleton width="8rem" height="0.875rem" />
						<Skeleton width="5rem" height="0.75rem" />
					</span>
				</li>
			{/each}
		</ul>
	{:else if games.length === 0}
		<div class="card padded" in:fade={{ duration: duration('base'), easing: easeOut }}>
			<EmptyState
				size="page"
				face={CAISSA_FACE}
				text="No games yet. Play a bot, and every game you finish waits here for a review with me."
			>
				{#snippet action()}
					<Button variant="primary" size="sm" href={resolve('/play')} icon="pawn">
						Play a bot
					</Button>
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		<table class="card" in:fade={{ duration: duration('base'), easing: easeOut }}>
			<thead>
				<tr>
					<th scope="col">Opponent</th>
					<th scope="col">Result</th>
					<th scope="col" class="number">Moves</th>
					<th scope="col" class="number">Accuracy</th>
					<th scope="col">Date</th>
					<th scope="col"><span class="visually-hidden">Actions</span></th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.game.id)}
					<tr>
						<td>
							<span class="opponent">
								<Avatar name={row.opponent.name} face={row.face} size={28} />
								<span class="name">{row.opponent.name}</span>
								{#if row.rating !== undefined}
									<span class="rating tabular">{row.rating}</span>
								{/if}
							</span>
						</td>
						<td><Result outcome={row.outcome} /></td>
						<td class="number tabular">{row.moves}</td>
						<td class="number tabular accuracy">{accuracy[row.game.id]?.toFixed(1) ?? ''}</td>
						<td class="date">{row.date}</td>
						<td class="action">
							<span class="actions">
								{#if row.outcome === 'unfinished'}
									<Button size="sm" href={row.href}>Continue</Button>
								{:else}
									<Button size="sm" variant="ghost" href={row.href}>Review</Button>
								{/if}
								<Button size="sm" variant="ghost" href={analyse(row.game)}>Analyse</Button>
								<IconButton
									icon="download"
									label="Download PGN"
									size="sm"
									onclick={() => downloadPgn(row.game)}
								/>
							</span>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>

		<ul class="card list">
			{#each games as game (game.id)}
				<li>
					<GameRow {game} accuracy={accuracy[game.id]}>
						{#snippet extra()}
							<span class="roomy">
								<Button size="sm" variant="ghost" href={analyse(game)}>Analyse</Button>
							</span>
							<IconButton
								icon="download"
								label="Download PGN"
								size="sm"
								onclick={() => downloadPgn(game)}
							/>
						{/snippet}
					</GameRow>
				</li>
			{/each}
		</ul>
	{/if}
</PushedPage>

<style>
	.list {
		margin: 0;
		padding: var(--space-1) 0;
		list-style: none;
	}

	/* Rows part from the text on, past the face. */
	.list li + li::before {
		content: '';
		display: block;
		height: 1px;
		margin-left: calc(var(--space-4) + var(--row-media) + var(--space-3));
		background: var(--border);
	}

	.placeholder {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 3.5rem;
		padding: var(--space-2) var(--space-4);
	}

	.lines {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.actions {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
	}

	.accuracy {
		font-weight: var(--weight-medium);
		color: var(--text-muted);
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
		font-weight: var(--weight-medium);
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
		transition: var(--transition-control);
	}

	@media (hover: hover) {
		tbody tr:hover {
			background: var(--surface-2);
		}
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
		font-weight: var(--weight-medium);
	}

	.rating,
	.date {
		color: var(--text-muted);
	}

	.action {
		width: 1%;
		text-align: right;
	}

	.roomy {
		display: none;
	}

	@media (min-width: 600px) {
		.roomy {
			display: contents;
		}
	}

	@media (min-width: 1100px) {
		table {
			display: table;
		}

		.list:not(.loading) {
			display: none;
		}
	}
</style>
