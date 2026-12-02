<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import { faceOf } from '#lib/bots/faces.ts';
	import { BOTS } from '#lib/bots/roster.ts';
	import { replay } from '#lib/chess/position.ts';
	import type { Fen, SquareName } from '#lib/chess/types.ts';
	import type { GameRecord } from '#lib/store/index.ts';
	import { playerRating } from '#lib/store/rating.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import GameRow from '#lib/ui/GameRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import { summarize } from '#lib/ui/games.ts';
	import { getStore } from './store.ts';

	let games = $state<GameRecord[] | null>(null);

	onMount(async () => {
		const store = await getStore();
		games = (await store?.games.list()) ?? [];
	});

	const rating = $derived(games ? playerRating(games) : null);
	const ongoing = $derived(games?.find((g) => !g.result));
	const recent = $derived((games ?? []).filter((g) => g !== ongoing).slice(0, 6));

	const ongoingView = $derived.by(() => {
		if (!ongoing) return null;
		const last = ongoing.moves.at(-1);
		return {
			...summarize(ongoing),
			fen: replay(ongoing.startFen, ongoing.moves).at(-1) as Fen,
			lastMove: last ? ([last.slice(0, 2), last.slice(2, 4)] as [SquareName, SquareName]) : null
		};
	});

	const featured = BOTS.filter((_, i) => i % 3 === 0);
	const play = resolve('/play');
</script>

<Page title="Home" hideTitle wide>
	<div class="home">
		<section class="panel play" aria-labelledby="play-title">
			<h2 id="play-title">Play</h2>
			<div class="actions">
				<Button variant="primary" size="lg" href={play} icon="pawn" block>Play a bot</Button>
				<Button href="{play}?opponent=friend" icon="handshake" block>
					Play a friend on this device
				</Button>
				<Button variant="ghost" href={resolve('/analysis')} icon="analysis" block>
					Analysis board
				</Button>
			</div>
			<div class="bots">
				<div class="bots-head">
					<h3>Bots</h3>
					<span class="tabular">{BOTS[0]?.rating}–{BOTS.at(-1)?.rating}</span>
				</div>
				<ul>
					{#each featured as bot (bot.id)}
						<li>
							<a href="{play}?opponent={bot.id}" title="{bot.name} {bot.rating}">
								<Avatar name={bot.name} face={faceOf(bot)} size={40} />
								<span class="bot-name">{bot.name}</span>
								<span class="bot-rating tabular">{bot.rating}</span>
							</a>
						</li>
					{/each}
				</ul>
			</div>
		</section>

		<div class="side">
			<section class="panel stats" aria-label="Your rating">
				{#if rating}
					<div class="stats-text">
						<span class="eyebrow">Rating</span>
						<span class="meta">
							{#if rating.games === 0}
								No rated games yet
							{:else}
								<span class="tabular">{rating.games}</span>
								{rating.games === 1 ? 'rated game' : 'rated games'}
							{/if}
						</span>
					</div>
					<span class="rating-value tabular">{Math.round(rating.rating)}</span>
				{/if}
			</section>

			{#if ongoingView && ongoing}
				<a class="panel continue" href={ongoingView.href}>
					<div class="mini-board" aria-hidden="true">
						<Board
							fen={ongoingView.fen}
							orientation={ongoingView.you}
							movable={null}
							lastMove={ongoingView.lastMove}
							coordinates={false}
						/>
					</div>
					<div class="continue-text">
						<span class="eyebrow">Unfinished game</span>
						<span class="continue-name">
							{ongoingView.opponent.name}
							{#if ongoingView.rating !== undefined}
								<span class="rating tabular">{ongoingView.rating}</span>
							{/if}
						</span>
						<span class="meta tabular">
							{ongoingView.moves}
							{ongoingView.moves === 1 ? 'move' : 'moves'}
						</span>
					</div>
					<span class="continue-action">Continue</span>
				</a>
			{/if}

			<section class="panel recent" aria-labelledby="recent-title">
				<header>
					<h2 id="recent-title">Recent games</h2>
					{#if recent.length > 0}<a href={resolve('/games')}>View all</a>{/if}
				</header>
				{#if games && recent.length === 0}
					<p class="empty">No games yet.</p>
				{:else}
					<ul>
						{#each recent as game (game.id)}
							<li><GameRow {game} /></li>
						{/each}
					</ul>
				{/if}
			</section>
		</div>
	</div>
</Page>

<style>
	.home {
		display: grid;
		gap: var(--space-3);
		align-items: start;
	}

	.panel {
		background: var(--surface);
		border-radius: var(--radius-lg);
	}

	.side {
		display: grid;
		gap: var(--space-3);
		min-width: 0;
	}

	.play {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		padding: var(--space-4);
	}

	.actions {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.bots {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding-top: var(--space-4);
		border-top: 1px solid var(--border);
	}

	.bots-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	h3,
	.eyebrow {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--text-muted);
	}

	.bots-head span {
		font-size: var(--text-sm);
		color: var(--text-faint);
	}

	.bots ul {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.bots a {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding: var(--space-2) 0;
		border-radius: var(--radius-md);
		text-decoration: none;
		transition:
			background-color var(--dur-fast) var(--ease),
			opacity var(--dur) var(--ease);
	}

	@media (hover: hover) {
		.bots a:hover {
			background: var(--surface-2);
		}
	}

	.bot-name {
		margin-top: var(--space-1);
		font-size: var(--text-sm);
		font-weight: 600;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bot-rating {
		font-size: var(--text-xs);
		color: var(--text-faint);
	}

	.continue {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-3);
		text-decoration: none;
		transition:
			background-color var(--dur-fast) var(--ease),
			opacity var(--dur) var(--ease);
	}

	@media (hover: hover) {
		.continue:hover {
			background: var(--surface-2);
		}
	}

	.mini-board {
		flex: none;
		width: 4rem;
		--board-radius: 3px;
	}

	.continue-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.continue-name {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rating {
		margin-left: var(--space-1);
		font-weight: 400;
		color: var(--text-muted);
	}

	.meta {
		font-size: var(--text-sm);
		color: var(--text-faint);
	}

	.continue-action {
		flex: none;
		display: inline-flex;
		align-items: center;
		height: 2rem;
		padding: 0 var(--space-3);
		border-radius: var(--radius-md);
		background: var(--surface-3);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.stats {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		min-height: 4.5rem;
		padding: var(--space-3) var(--space-4);
	}

	.stats-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.rating-value {
		font-size: var(--text-2xl);
		font-weight: 700;
		line-height: 1.2;
	}

	.recent header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		padding: var(--space-4) var(--space-4) var(--space-2);
	}

	.recent header a {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: 600;
		text-decoration: none;
	}

	@media (hover: hover) {
		.recent header a:hover {
			color: var(--text);
		}
	}

	.recent ul {
		margin: 0;
		padding: 0 0 var(--space-1);
		list-style: none;
	}

	.recent li + li {
		border-top: 1px solid var(--border);
	}

	.empty {
		padding: 0 var(--space-4) var(--space-4);
		color: var(--text-faint);
	}

	@media (min-width: 900px) {
		.home {
			grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
			gap: var(--space-5);
		}

		.side {
			gap: var(--space-5);
		}

		.play {
			padding: var(--space-5);
		}
	}
</style>
