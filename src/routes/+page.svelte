<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import { CAISSA_FACE, faceOf } from '#lib/bots/faces.ts';
	import { BOTS, botById } from '#lib/bots/roster.ts';
	import { START_FEN, replay, turnOf } from '#lib/chess/position.ts';
	import type { Fen, SquareName, Uci } from '#lib/chess/types.ts';
	import { lineOf, solverOf } from '#lib/puzzles/solve.ts';
	import { puzzleRating, streakOf } from '#lib/puzzles/rating.ts';
	import { themeLabel } from '#lib/puzzles/themes.ts';
	import type { GameRecord, PuzzleRecord } from '#lib/store/index.ts';
	import { START_RATING, playerRating } from '#lib/store/rating.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Bubble from '#lib/ui/Bubble.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import GameRow from '#lib/ui/GameRow.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconTile from '#lib/ui/IconTile.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Section from '#lib/ui/Section.svelte';
	import Sparkline from '#lib/ui/Sparkline.svelte';
	import { NO_GAMES, summarize } from '#lib/ui/games.ts';
	import { accuracies } from './accuracy.svelte.ts';
	import { library } from './library.svelte.ts';
	import { lastChoice } from './play/handoff.ts';
	import { signed } from './puzzles/Score.svelte';
	import { getStore } from './store.ts';

	/** How many finished games Home lists, the newest first. */
	const RECENT = 5;
	/** How many of the latest ratings a trend line draws. */
	const TREND = 20;

	const games = $derived(library.games);
	/** Whether the games were still loading when Home opened, so they fade in once read. */
	const arriving = library.games === null;

	const finished = $derived((games ?? []).filter((g) => g.result).slice(0, RECENT));
	$effect(() => void accuracies.read(finished));

	/** Every puzzle dealt, newest first, once the store has answered. */
	let puzzles = $state.raw<readonly PuzzleRecord[] | null>(null);
	onMount(() => {
		void (async () => {
			const store = await getStore();
			puzzles = (await store?.puzzles.list().catch(() => undefined)) ?? [];
		})();
	});

	const fromLast = (moves: readonly Uci[]) => {
		const last = moves.at(-1);
		return last ? ([last.slice(0, 2), last.slice(2, 4)] as [SquareName, SquareName]) : null;
	};
	/** The change the latest point made, in whole points. */
	const changeOf = (points: readonly { rating: number }[]) =>
		points.length
			? Math.round(points.at(-1)!.rating) -
				Math.round(points.length > 1 ? points.at(-2)!.rating : START_RATING)
			: null;
	/** The points a trend line draws: the start, then each rating after it. */
	const trendOf = (points: readonly { rating: number }[]) =>
		[START_RATING, ...points.map((p) => p.rating)].slice(-TREND);

	/** The rating from games against bots without aids, and the games' tally. */
	const rating = $derived.by(() => {
		if (!games) return null;
		const standing = playerRating(games);
		const tally = { won: 0, lost: 0, draw: 0 };
		for (const game of games) {
			const { outcome } = summarize(game);
			if (outcome !== 'unfinished') tally[outcome]++;
		}
		return { ...standing, change: changeOf(standing.history), tally };
	});

	/** The puzzle rating, its change and streak, and the puzzle left open on its board. */
	const puzzle = $derived.by(() => {
		if (!puzzles) return null;
		const standing = puzzleRating(puzzles);
		const open = puzzles[0] && !puzzles[0].done ? puzzles[0] : null;
		const solve = resolve('/puzzles/solve');
		return {
			...standing,
			change: changeOf(standing.history),
			streak: streakOf(standing),
			href: open?.theme ? `${solve}?${new URLSearchParams({ theme: open.theme })}` : solve,
			open: open && {
				fen: lineOf(open.puzzle, open.progress).at(-1)!,
				orientation: solverOf(open.puzzle),
				lastMove: fromLast(open.puzzle.moves.slice(0, open.progress)),
				theme: themeLabel(open.theme)
			}
		};
	});

	/** The newest unfinished game, drawn as it stands. */
	const open = $derived.by(() => {
		const game = games?.find((g) => !g.result);
		return game ? continued(game) : null;
	});

	function continued(game: GameRecord) {
		const row = summarize(game);
		const fen = replay(game.startFen, game.moves).at(-1) as Fen;
		const moves = `${row.moves} ${row.moves === 1 ? 'move' : 'moves'}`;
		const together = game.white.kind === 'human' && game.black.kind === 'human';
		return {
			href: library.continueHref(game, row.href),
			name: row.opponent.name,
			rating: row.rating,
			face: row.face,
			status: together ? 'On this device' : turnOf(fen) === row.you ? 'Your move' : 'Their move',
			yours: !together && turnOf(fen) === row.you,
			moves,
			fen,
			orientation: row.you,
			lastMove: fromLast(game.moves)
		};
	}

	/** The bot played last, or the first one, who greets the player beside Play. */
	const next = (() => {
		const last = lastChoice().bot;
		return (last && botById(last)) || BOTS[0]!;
	})();
	/** Straight to the options of a game against that bot. */
	const nextHref = `${resolve('/play')}?${new URLSearchParams({ opponent: next.id, step: 'options' })}`;
</script>

{#snippet miniBoard(
	fen: Fen,
	orientation: 'white' | 'black',
	lastMove: [SquareName, SquareName] | null
)}
	<span class="mini-board" aria-hidden="true">
		<Board {fen} {orientation} movable={null} {lastMove} coordinates={false} />
	</span>
{/snippet}

<Page title="Home" wide>
	{#if games}
		<div class="home" class:arriving>
			<div class="main">
				<!--
					Play, with the bot who would play. A wider screen leads with it, beside a board set
					up; a phone shows the bot, a tap from its options, and docks Play over the tab bar.
				-->
				<section class="card hero" aria-label="Play a game">
					<span class="hero-board">{@render miniBoard(START_FEN, 'white', null)}</span>
					<div class="hero-body">
						<a class="hero-who" href={nextHref} aria-label="Play {next.name}, {next.rating}">
							<Avatar name={next.name} face={faceOf(next)} size={72} />
							<span class="hero-text">
								<Bubble tail="start" tailAt="1rem">{next.lines.greet}</Bubble>
								<span class="hero-name">
									{next.name} <span class="tabular rating">{next.rating}</span>
								</span>
							</span>
						</a>
						<div class="hero-actions">
							<Button variant="primary" size="xl" href={resolve('/play')} icon="pawn" block>
								Play
							</Button>
							<Button href={resolve('/friend')} icon="link" size="lg" block>Play a friend</Button>
						</div>
					</div>
				</section>

				{#if open}
					<div class="continue-section">
						<Section title="Continue">
							<a class="card interactive continue" href={open.href}>
								{@render miniBoard(open.fen, open.orientation, open.lastMove)}
								<span class="continue-text">
									<span class="continue-who">
										<Avatar name={open.name} face={open.face} size={32} />
										<span class="continue-name">
											{open.name}
											{#if open.rating !== undefined}
												<span class="tabular rating">{open.rating}</span>
											{/if}
										</span>
									</span>
									<span class="continue-status" class:yours={open.yours}>{open.status}</span>
									<span class="detail tabular">{open.moves}</span>
									<span class="continue-go">Continue <Icon name="chevron" size={16} /></span>
								</span>
							</a>
						</Section>
					</div>
				{/if}

				<Section title="Recent games">
					{#if finished.length === 0}
						<div class="card padded welcome">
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

			<div class="side">
				<a class="card interactive stat" href={resolve('/games')}>
					<span class="stat-head">
						<IconTile icon="trend" tint="green" size={24} />
						<span class="stat-name">Rating</span>
						<span class="go"><Icon name="chevron" size={16} /></span>
					</span>
					{#if rating && rating.games > 0}
						<span class="figure-line">
							<span class="figure tabular">{Math.round(rating.rating)}</span>
							{#if rating.change !== null}
								<span
									class="change tabular"
									class:up={rating.change > 0}
									class:down={rating.change < 0}
								>
									{signed(rating.change)}
								</span>
							{/if}
						</span>
						<span class="trend">
							<Sparkline
								values={trendOf(rating.history)}
								label="Rating over the last {Math.min(rating.games, TREND)} rated games"
							/>
						</span>
						<span class="tally tabular">
							<span class="won">{rating.tally.won} W</span>
							<span class="lost">{rating.tally.lost} L</span>
							<span class="draw">{rating.tally.draw} D</span>
						</span>
					{:else}
						<span class="figure-line"><span class="figure unrated">Unrated</span></span>
						<span class="detail wraps">Win or lose a game against a bot without aids.</span>
					{/if}
				</a>

				<a class="card interactive stat puzzle" href={puzzle?.href ?? resolve('/puzzles/solve')}>
					<span class="stat-head">
						<IconTile icon="puzzle" tint="orange" size={24} />
						<span class="stat-name">Puzzles</span>
						<span class="go">
							{puzzle?.open ? 'Continue' : 'Solve'}<Icon name="chevron" size={16} />
						</span>
					</span>
					<span class="figure-line" class:loading={!puzzle}>
						<span class="figure tabular">{puzzle ? Math.round(puzzle.rating) : START_RATING}</span>
						{#if puzzle?.change != null}
							<span
								class="change tabular"
								class:up={puzzle.change > 0}
								class:down={puzzle.change < 0}
							>
								{signed(puzzle.change)}
							</span>
						{/if}
					</span>
					{#if puzzle?.open}
						<span class="puzzle-board">
							{@render miniBoard(puzzle.open.fen, puzzle.open.orientation, puzzle.open.lastMove)}
							<span class="puzzle-caption">
								<span class="to-move">
									<span class="side-dot {puzzle.open.orientation}"></span>
									{puzzle.open.orientation === 'white' ? 'White' : 'Black'} to move
								</span>
								<span class="detail">{puzzle.open.theme}</span>
							</span>
						</span>
					{:else if puzzle?.history.length}
						<span class="trend">
							<Sparkline
								values={trendOf(puzzle.history)}
								label="Puzzle rating over the latest puzzles"
							/>
						</span>
					{/if}
					<span class="detail wraps">
						{#if puzzle?.streak && puzzle.streak > 1}
							<Icon name="fire" size={14} fill />{puzzle.streak} in a row
						{:else if puzzle?.history.length}
							{puzzle.history.length}
							{puzzle.history.length === 1 ? 'puzzle' : 'puzzles'} solved or missed
						{:else}
							Solve your first to start your rating.
						{/if}
					</span>
				</a>
			</div>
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

	.main,
	.side {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		min-width: 0;
	}

	/* A phone reads the ratings first, side by side, then what to pick up and the games. */
	.side {
		order: -1;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-3);
	}

	.arriving {
		animation: arrive var(--dur) var(--ease-out);
	}

	@keyframes arrive {
		from {
			opacity: 0;
		}
	}

	.rating {
		color: var(--text-faint);
		font-weight: var(--weight-medium);
	}

	.detail {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
		overflow: hidden;
		color: var(--text-faint);
		font-size: var(--text-sm);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Play, with the bot who would play. */
	.hero {
		display: flex;
		padding: var(--space-3) var(--space-4);
	}

	.hero-board,
	.hero-actions {
		display: none;
	}

	.hero-body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.hero-who {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
		color: inherit;
		text-decoration: none;
	}

	.hero-who > :global(svg) {
		flex: none;
	}

	.hero-text {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-2);
		min-width: 0;
	}

	.hero-name {
		padding-left: var(--space-1);
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-tight);
	}

	.hero-actions {
		flex-direction: column;
		gap: var(--space-3);
	}

	/* The game to pick up: its board as it stands, and whose move it is. */
	.continue {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-3);
		color: var(--text);
	}

	.mini-board {
		flex: none;
		display: block;
		width: 6.5rem;
		--board-radius: var(--radius-md);
	}

	.continue-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-1);
	}

	.continue-who {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
		max-width: 100%;
	}

	.continue-name {
		min-width: 0;
		overflow: hidden;
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.continue-status {
		margin-top: var(--space-1);
		color: var(--text-muted);
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
	}

	.continue-status.yours {
		color: var(--primary-text);
	}

	.continue-go,
	.go {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		color: var(--primary-text);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
	}

	.continue-go {
		margin-top: auto;
	}

	/* A rating, how it moved and where it is going: each card opens what it comes from. */
	.stat {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
		padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
		color: var(--text);
	}

	.stat-head {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.stat-name {
		color: var(--text-muted);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
	}

	.figure-line {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		height: calc(var(--text-3xl) * 1.1);
	}

	.loading {
		visibility: hidden;
	}

	.figure {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-3xl);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-none);
	}

	.unrated {
		color: var(--text-muted);
		font-size: var(--text-2xl);
		font-weight: var(--weight-bold);
	}

	.change {
		color: var(--text-faint);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-heavy);
	}

	.change.up {
		color: var(--primary-text);
	}

	.change.down {
		color: var(--danger-text);
	}

	.trend {
		display: block;
		height: 2rem;
	}

	.tally {
		display: flex;
		gap: var(--space-3);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
	}

	.won {
		color: var(--primary-text);
	}

	.lost {
		color: var(--danger-text);
	}

	.draw {
		color: var(--text-faint);
	}

	.stat .go {
		margin-left: auto;
	}

	.stat .detail :global(.icon) {
		color: var(--tile-orange);
	}

	.wraps {
		flex-wrap: wrap;
		overflow: visible;
		white-space: normal;
		line-height: var(--leading-snug);
	}

	.puzzle-board {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.puzzle-board .mini-board {
		width: 4.5rem;
	}

	.puzzle-caption {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
	}

	.to-move {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
	}

	.side-dot {
		width: 0.625rem;
		height: 0.625rem;
		border-radius: 50%;
		box-shadow: inset 0 0 0 1px var(--border-strong);
	}

	.side-dot.white {
		background: var(--white-side);
	}

	.side-dot.black {
		background: var(--black-side);
	}

	/*
	 * A phone stacks the cards in one column: the game to pick up first, the ratings side by
	 * side, the bot to play, then the games.
	 */
	@media (max-width: 759px) {
		.main {
			display: contents;
		}

		.continue-section {
			order: -2;
		}

		.puzzle-board {
			gap: var(--space-2);
		}

		.puzzle-board .mini-board {
			width: 3.5rem;
		}

		.to-move {
			font-size: var(--text-xs);
			white-space: nowrap;
		}
	}

	/*
	 * A phone keeps Play above the tab bar, in reach of a thumb, and the page room under its
	 * content for it. A desktop leads with Play instead.
	 */
	.dock {
		position: fixed;
		inset: auto 0 calc(var(--tabbar-height) + var(--safe-bottom)) 0;
		z-index: var(--z-chrome);
		padding: var(--space-3) max(var(--space-4), var(--safe-right)) var(--space-3)
			max(var(--space-4), var(--safe-left));
		background: var(--bg);
	}

	.dock::before {
		content: '';
		position: absolute;
		inset: auto 0 100% 0;
		height: var(--edge-fade);
		background: var(--fade-into-bg);
		pointer-events: none;
	}

	.dock :global(.button) {
		height: 3.5rem;
		font-size: var(--text-xl);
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

		.home {
			display: grid;
			grid-template-columns: minmax(0, 1fr) minmax(16rem, 22rem);
			align-items: start;
			gap: var(--space-6);
		}

		.side {
			order: 0;
			display: flex;
			gap: var(--space-4);
		}

		/* A wider screen's lead: a board set up, and beside it the bot, Play and a friend. */
		.hero {
			align-items: center;
			gap: var(--space-6);
			padding: var(--space-5);
		}

		.hero-board {
			display: block;
			flex: 0 1 15rem;
			min-width: 10rem;
		}

		.hero-board .mini-board {
			width: 100%;
		}

		.hero-actions {
			display: flex;
		}

		.hero-name {
			font-size: var(--text-xl);
		}

		.hero-text :global(.bubble) {
			font-size: var(--text-md);
			padding: var(--space-2) var(--space-3);
		}

		.stat {
			gap: var(--space-3);
			padding: var(--space-4) var(--space-5) var(--space-5);
		}

		.figure {
			font-size: 2.5rem;
		}

		.figure-line {
			height: 2.75rem;
		}

		.trend {
			height: 3.5rem;
		}

		.continue .mini-board {
			width: 8.5rem;
		}

		.puzzle-board .mini-board {
			width: 7rem;
		}
	}

	@media (min-width: 760px) and (max-width: 1099px) {
		.hero-board {
			display: none;
		}
	}
</style>
