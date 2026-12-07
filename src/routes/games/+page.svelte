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
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import PushedPage from '#lib/ui/PushedPage.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { NO_GAMES, summarize } from '#lib/ui/games.ts';
	import { library } from '../library.svelte.ts';
	import { accuracies } from '../accuracy.svelte.ts';

	/** How long a finger rests on a row before it opens the game's actions. */
	const LONG_PRESS_MS = 450;
	/** How far a finger may drift on a row and still hold it, rather than scroll. */
	const DRIFT_PX = 8;

	const games = $derived(library.games);
	const accuracy = $derived(accuracies.byGame);
	$effect(() => {
		if (games) void accuracies.read(games);
	});

	const analyse = (game: GameRecord) =>
		`${resolve('/analysis')}?game=${game.id}&ply=${game.moves.length}`;

	/** The games' results from the player's side, for the bar over the list. */
	const tally = $derived.by(() => {
		const counts = { won: 0, lost: 0, draw: 0 };
		for (const game of games ?? []) {
			const { outcome } = summarize(game);
			if (outcome !== 'unfinished') counts[outcome]++;
		}
		return { ...counts, total: counts.won + counts.lost + counts.draw };
	});

	/** The game whose actions are open, in a sheet. */
	let acting = $state<GameRecord | null>(null);
	let sheetOpen = $state(false);
	const actingRow = $derived(acting ? summarize(acting) : null);

	function actOn(game: GameRecord) {
		acting = game;
		sheetOpen = true;
	}

	/**
	 * A finger held still on a row opens its game's actions, and the tap it would have been
	 * opens nothing. A finger that moves is a scroll, and lets the row go.
	 */
	let held: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null;
	let swallow = false;

	function hold(event: PointerEvent, game: GameRecord) {
		if (event.pointerType !== 'touch') return;
		release();
		held = {
			x: event.clientX,
			y: event.clientY,
			timer: setTimeout(() => {
				held = null;
				swallow = true;
				navigator.vibrate?.(10);
				actOn(game);
			}, LONG_PRESS_MS)
		};
	}

	function drift(event: PointerEvent) {
		if (held && Math.hypot(event.clientX - held.x, event.clientY - held.y) > DRIFT_PX) release();
	}

	function release() {
		if (held) clearTimeout(held.timer);
		held = null;
	}

	function click(event: MouseEvent) {
		if (!swallow) return;
		swallow = false;
		event.preventDefault();
		event.stopPropagation();
	}
</script>

<PushedPage title="Games" parent={resolve('/')}>
	{#if !games}
		<ul class="card list loading" aria-hidden="true">
			{#each { length: 3 }, i (i)}
				<li class="placeholder">
					<Skeleton circle height="2.5rem" />
					<span class="lines">
						<Skeleton width="8rem" height="1rem" />
						<Skeleton width="5rem" height="0.75rem" />
					</span>
				</li>
			{/each}
		</ul>
	{:else if games.length === 0}
		<div class="card padded" in:fade={{ duration: duration('base'), easing: easeOut }}>
			<EmptyState face={CAISSA_FACE} text={NO_GAMES}>
				{#snippet action()}
					<Button variant="primary" href={resolve('/play')} icon="pawn">Play a bot</Button>
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		<div class="games" in:fade={{ duration: duration('base'), easing: easeOut }}>
			{#if tally.total > 0}
				<section class="card record" aria-label="Your results">
					<span class="figure tabular">
						{tally.total}
						<span class="unit">{tally.total === 1 ? 'game' : 'games'}</span>
					</span>
					<span class="counts tabular">
						<span class="won">{tally.won} won</span>
						<span class="lost">{tally.lost} lost</span>
						<span class="draw">{tally.draw} drawn</span>
					</span>
					<span class="split" aria-hidden="true">
						{#each ['won', 'draw', 'lost'] as const as part (part)}
							{#if tally[part]}<span class={part} style:flex-grow={tally[part]}></span>{/if}
						{/each}
					</span>
				</section>
			{/if}

			<ul class="card list">
				{#each games as game (game.id)}
					<li
						onpointerdown={(event) => hold(event, game)}
						onpointermove={drift}
						onpointerup={release}
						onpointercancel={release}
						onclickcapture={click}
					>
						<GameRow {game} accuracy={accuracy[game.id]}>
							{#snippet extra()}
								<span class="roomy">
									<Button size="sm" variant="ghost" href={analyse(game)}>Analyse</Button>
									<IconButton
										icon="download"
										label="Download PGN"
										size="sm"
										onclick={() => downloadPgn(game)}
									/>
								</span>
							{/snippet}
						</GameRow>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</PushedPage>

<Sheet bind:open={sheetOpen} title={actingRow ? `vs ${actingRow.opponent.name}` : 'Game'}>
	{#snippet header()}
		{#if actingRow}
			<span class="sheet-head">
				<Avatar name={actingRow.opponent.name} face={actingRow.face} size={32} />
				<span>
					<span class="sheet-name">vs {actingRow.opponent.name}</span>
					<span class="sheet-date">{actingRow.date}</span>
				</span>
			</span>
		{/if}
	{/snippet}
	{#if acting && actingRow}
		<div class="actions">
			<List>
				<ListRow
					title={actingRow.outcome === 'unfinished' ? 'Continue' : 'Game review'}
					href={actingRow.href}
				/>
				<ListRow title="Analyse" href={analyse(acting)} />
				<ListRow
					title="Download PGN"
					onclick={() => {
						sheetOpen = false;
						if (acting) downloadPgn(acting);
					}}
				/>
			</List>
		</div>
	{/if}
</Sheet>

<style>
	.games {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.list {
		margin: 0;
		padding: var(--space-1) 0;
		list-style: none;
	}

	.list li {
		-webkit-touch-callout: none;
	}

	/* Rows part from the text on, past the face. */
	.list li + li::before {
		content: '';
		display: block;
		height: 1px;
		margin-left: calc(var(--space-4) + 2.5rem + var(--space-3));
		background: var(--border);
	}

	.placeholder {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 4rem;
		padding: var(--space-2) var(--space-4);
	}

	.lines {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	/* The results at a glance: how many, how they went, and their split as one bar. */
	.record {
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: baseline;
		gap: var(--space-2) var(--space-4);
		padding: var(--space-4);
	}

	.figure {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-2xl);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-none);
	}

	.unit {
		color: var(--text-faint);
		font-size: var(--text-md);
		font-weight: var(--weight-bold);
	}

	.counts {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-3);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
	}

	.counts .won {
		color: var(--primary-text);
	}

	.counts .lost {
		color: var(--danger-text);
	}

	.counts .draw {
		color: var(--text-faint);
	}

	.split {
		grid-column: 1 / -1;
		display: flex;
		gap: 2px;
		height: 0.5rem;
		overflow: hidden;
		border-radius: var(--radius-full);
		background: var(--surface-3);
	}

	.split span {
		flex-basis: 0;
	}

	.split .won {
		background: var(--win);
	}

	.split .lost {
		background: var(--loss);
	}

	.split .draw {
		background: var(--draw);
	}

	/* A phone keeps the row for the game, and a finger held on it opens the rest. */
	.roomy {
		display: none;
	}

	@media (min-width: 600px) {
		.roomy {
			display: contents;
		}
	}

	.sheet-head {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
	}

	.sheet-head > span {
		display: flex;
		flex-direction: column;
	}

	.sheet-name {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-tight);
	}

	.sheet-date {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.actions {
		padding-bottom: var(--space-2);
	}
</style>
