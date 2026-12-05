<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import { CAISSA_FACE } from '#lib/bots/faces.ts';
	import { replay, turnOf } from '#lib/chess/position.ts';
	import type { Fen, SquareName } from '#lib/chess/types.ts';
	import { puzzleRating } from '#lib/puzzles/rating.ts';
	import type { PuzzleRecord } from '#lib/store/index.ts';
	import { playerRating } from '#lib/store/rating.ts';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import GameRow from '#lib/ui/GameRow.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Section from '#lib/ui/Section.svelte';
	import { NO_GAMES, summarize } from '#lib/ui/games.ts';
	import { accuracies } from './accuracy.svelte.ts';
	import { library } from './library.svelte.ts';
	import { getStore } from './store.ts';

	/** How many finished games Home lists, the newest first. */
	const RECENT = 5;

	const games = $derived(library.games);
	/** Whether the games were still loading when Home opened, so they fade in once read. */
	const arriving = library.games === null;

	const finished = $derived((games ?? []).filter((g) => g.result).slice(0, RECENT));
	$effect(() => void accuracies.read(finished));

	/** Every puzzle dealt, once the store has answered. */
	let puzzles = $state.raw<readonly PuzzleRecord[] | null>(null);
	onMount(() => {
		void (async () => {
			const store = await getStore();
			puzzles = (await store?.puzzles.list().catch(() => undefined)) ?? [];
		})();
	});

	/** The player's two ratings: from games against bots without aids, and from puzzles. */
	const rating = $derived(games ? playerRating(games) : null);
	const puzzle = $derived(puzzles ? puzzleRating(puzzles) : null);
	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

	/** The newest unfinished game, drawn as it stands. */
	const open = $derived.by(() => {
		const game = games?.find((g) => !g.result);
		if (!game) return null;
		const row = summarize(game);
		const fen = replay(game.startFen, game.moves).at(-1) as Fen;
		const last = game.moves.at(-1);
		const moves = `${row.moves} ${row.moves === 1 ? 'move' : 'moves'}`;
		const together = game.white.kind === 'human' && game.black.kind === 'human';
		return {
			href: library.continueHref(game, row.href),
			name: row.rating === undefined ? row.opponent.name : `${row.opponent.name} ${row.rating}`,
			subtitle: together
				? `On this device · ${moves}`
				: `${turnOf(fen) === row.you ? 'Your move' : 'Their move'} · ${moves}`,
			fen,
			orientation: row.you,
			lastMove: last ? ([last.slice(0, 2), last.slice(2, 4)] as [SquareName, SquareName]) : null
		};
	});
</script>

<Page title="Home">
	{#if games}
		<div class="home" class:arriving>
			{#if open}
				<Section title="Continue">
					<div class="continue">
						<List>
							<ListRow title={open.name} subtitle={open.subtitle} href={open.href}>
								{#snippet media()}
									<span class="mini-board" aria-hidden="true">
										<Board
											fen={open.fen}
											orientation={open.orientation}
											movable={null}
											lastMove={open.lastMove}
											coordinates={false}
										/>
									</span>
								{/snippet}
							</ListRow>
						</List>
					</div>
				</Section>
			{/if}

			<div class="ratings">
				<a class="card interactive tile" href={resolve('/games')}>
					<span class="tile-name"><Icon name="pawn" size={18} />Rating</span>
					{#if rating && rating.games > 0}
						<span class="figure tabular">{Math.round(rating.rating)}</span>
						<span class="detail">{plural(rating.games, 'rated game', 'rated games')}</span>
					{:else}
						<span class="figure unrated">Unrated</span>
						<span class="detail">Play a bot without aids</span>
					{/if}
				</a>
				<a class="card interactive tile" href={resolve('/puzzles')}>
					<span class="tile-name"><Icon name="puzzle" size={18} />Puzzles</span>
					<span class="figure tabular" class:loading={!puzzle}>
						{puzzle ? Math.round(puzzle.rating) : ' '}
					</span>
					<span class="detail">
						{#if puzzle?.history.length}{plural(puzzle.history.length, 'puzzle', 'puzzles')}
						{:else}Solve your first{/if}
					</span>
				</a>
			</div>

			<Section title="Recent games">
				{#if finished.length === 0}
					<div class="card padded">
						<EmptyState face={CAISSA_FACE} text={NO_GAMES} />
					</div>
				{:else}
					<div class="recent">
						<List>
							{#each finished as game (game.id)}
								<GameRow {game} accuracy={accuracies.byGame[game.id]} />
							{/each}
							<ListRow title="View all games" href={resolve('/games')} />
						</List>
					</div>
				{/if}
			</Section>
		</div>
	{/if}

	<div class="room"></div>
	<div class="dock">
		<Button variant="primary" size="xl" href={resolve('/play')} icon="pawn" block>Play</Button>
	</div>
</Page>

<style>
	.home {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.arriving {
		animation: arrive var(--dur) var(--ease-out);
	}

	@keyframes arrive {
		from {
			opacity: 0;
		}
	}

	.continue {
		--row-media: 3.5rem;
	}

	/* The two ratings side by side, each opening what it comes from. */
	.ratings {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-3);
	}

	.tile {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: var(--space-3) var(--space-4);
		color: var(--text);
	}

	.tile:active {
		background: var(--surface-2);
	}

	.tile-name {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	/* As tall in either tile, the figure or the word that stands in for one. */
	.figure {
		display: flex;
		align-items: center;
		height: calc(var(--text-2xl) * 1.2);
		font-size: var(--text-2xl);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-tight);
	}

	.unrated {
		color: var(--text-muted);
		font-size: var(--text-xl);
		font-weight: var(--weight-bold);
	}

	.loading {
		visibility: hidden;
	}

	.detail {
		overflow: hidden;
		color: var(--text-faint);
		font-size: var(--text-sm);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mini-board {
		width: 100%;
		--board-radius: var(--radius-sm);
	}

	/* Rows part from the text on, past the face. */
	.recent {
		--divider-start: calc(var(--space-4) + var(--row-media) + var(--space-3));
	}

	/*
	 * A phone keeps Play above the tab bar, in reach of a thumb, and the page room under its
	 * content for it. A desktop's sidebar holds Play instead.
	 */
	.dock {
		position: fixed;
		inset: auto 0 calc(var(--tabbar-height) + var(--safe-bottom)) 0;
		z-index: var(--z-chrome);
		padding: var(--space-3) max(var(--space-4), var(--safe-right)) var(--space-3)
			max(var(--space-4), var(--safe-left));
		background: var(--bg);
	}

	.dock :global(.button) {
		height: 3.5rem;
		font-size: var(--text-xl);
		font-weight: var(--weight-bold);
	}

	/* Under the content, the height of the dock, so the content scrolls clear of it. */
	.room {
		flex: none;
		height: calc(3.5rem + var(--space-3));
	}

	@media (min-width: 760px) {
		.room,
		.dock {
			display: none;
		}
	}
</style>
