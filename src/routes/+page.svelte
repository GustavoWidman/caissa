<script lang="ts">
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import { BOTS, botById } from '#lib/bots/roster.ts';
	import { START_FEN, replay } from '#lib/chess/position.ts';
	import type { Fen, SquareName } from '#lib/chess/types.ts';
	import type { GameRecord } from '#lib/store/index.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import GameRow from '#lib/ui/GameRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import { getStore } from './store.ts';

	let games = $state<GameRecord[]>([]);
	const desktop = new MediaQuery('(min-width: 900px)');

	onMount(async () => {
		const store = await getStore();
		games = (await store?.games.list({ limit: 8 })) ?? [];
	});

	const ongoing = $derived(games.find((g) => !g.result));
	const recent = $derived(games.filter((g) => g !== ongoing).slice(0, 6));

	const ongoingView = $derived.by(() => {
		if (!ongoing) return null;
		const fen = replay(ongoing.startFen, ongoing.moves).at(-1) as Fen;
		const last = ongoing.moves.at(-1);
		const you =
			ongoing.black.kind === 'human' && ongoing.white.kind !== 'human' ? 'black' : 'white';
		const opponent = you === 'white' ? ongoing.black : ongoing.white;
		return {
			fen,
			you,
			opponent,
			hue: opponent.kind === 'bot' ? botById(opponent.botId)?.hue : undefined,
			lastMove: last ? ([last.slice(0, 2), last.slice(2, 4)] as [SquareName, SquareName]) : null
		} as const;
	});

	const featured = BOTS.filter((_, i) => i % 2 === 0).slice(0, 6);
	const lowest = BOTS[0]?.rating ?? 0;
	const highest = BOTS.at(-1)?.rating ?? 0;
</script>

<Page title="Home" hideTitle wide>
	<div class="grid">
		{#if desktop.current}
			<div class="showcase" aria-hidden="true">
				<Board fen={START_FEN} orientation="white" movable={null} />
			</div>
		{/if}
		<section class="hero card">
			<div class="avatars" aria-hidden="true">
				{#each featured as bot, i (bot.id)}
					<span class="stack" style:--i={i} style:--lift={Math.abs(i - 2.5)}>
						<Avatar name={bot.name} hue={bot.hue} size={52} />
					</span>
				{/each}
			</div>
			<div class="pitch">
				<h1>Play a bot</h1>
				<p>{BOTS.length} opponents, rated {lowest} to {highest}.</p>
			</div>
			<Button variant="primary" size="xl" href={resolve('/play')} icon="pawn" block>
				Choose a bot
			</Button>
			<Button variant="ghost" href={resolve('/analysis')} icon="analysis">Analysis board</Button>
		</section>

		{#if ongoingView}
			<section class="continue card">
				<div class="mini-board">
					<Board
						fen={ongoingView.fen}
						orientation={ongoingView.you}
						movable={null}
						lastMove={ongoingView.lastMove}
						coordinates={false}
					/>
				</div>
				<div class="continue-text">
					<h2>Game in progress</h2>
					<div class="opponent">
						<Avatar name={ongoingView.opponent.name} hue={ongoingView.hue} size={28} />
						<span>vs {ongoingView.opponent.name}</span>
					</div>
					<Button
						variant="primary"
						href={resolve('/play/[id]', { id: ongoing?.id ?? '' })}
						icon="next"
					>
						Continue
					</Button>
				</div>
			</section>
		{/if}

		<section class="recent card">
			<header>
				<h2>Recent games</h2>
				{#if recent.length > 0}<a href={resolve('/games')}>View all</a>{/if}
			</header>
			{#if recent.length === 0}
				<p class="empty">No games yet. Finished games show up here.</p>
			{:else}
				<ul>
					{#each recent as game (game.id)}
						<li><GameRow {game} /></li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>
</Page>

<style>
	.grid {
		display: grid;
		gap: var(--space-4);
	}

	.hero {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-8) var(--space-5) var(--space-5);
		text-align: center;
		overflow: hidden;
		background:
			radial-gradient(
				120% 80% at 50% 0%,
				color-mix(in srgb, var(--primary) 16%, transparent),
				transparent 70%
			),
			var(--surface);
	}

	.avatars {
		display: flex;
		padding-left: 14px;
	}

	.stack {
		margin-left: -14px;
		border-radius: 14px;
		box-shadow: 0 0 0 3px var(--surface);
		rotate: calc((var(--i) - 2.5) * 4deg);
		translate: 0 calc(var(--lift) * 3px);
		animation: deal var(--dur-slow) var(--ease-spring) backwards;
		animation-delay: calc(var(--i) * 40ms);
	}

	.pitch h1 {
		font-size: var(--text-3xl);
	}

	.pitch p {
		color: var(--text-muted);
		margin-top: var(--space-1);
	}

	.continue {
		display: flex;
		gap: var(--space-4);
		padding: var(--space-4);
		align-items: center;
	}

	.mini-board {
		width: 7.5rem;
		flex: none;
		--board-radius: 6px;
	}

	.continue-text {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-3);
		min-width: 0;
	}

	.opponent {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--text-muted);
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

	.recent header a:hover {
		color: var(--text);
	}

	.recent ul {
		margin: 0;
		padding: 0 0 var(--space-2);
		list-style: none;
	}

	.recent li + li {
		border-top: 1px solid var(--border);
	}

	.empty {
		padding: var(--space-2) var(--space-4) var(--space-6);
		color: var(--text-muted);
	}

	@media (min-width: 900px) {
		.grid {
			grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
			align-items: start;
			gap: var(--space-6);
		}

		.showcase {
			grid-row: span 3;
			--board-radius: 8px;
			filter: drop-shadow(0 18px 30px rgb(0 0 0 / 0.3));
		}

		.hero,
		.continue,
		.recent {
			grid-column: 2;
		}
	}

	@keyframes deal {
		from {
			opacity: 0;
			translate: 0 12px;
		}
	}
</style>
