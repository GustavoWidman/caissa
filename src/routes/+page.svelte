<script lang="ts">
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import { CAISSA_FACE, faceOf } from '#lib/bots/faces.ts';
	import { BOTS, botById } from '#lib/bots/roster.ts';
	import { replay } from '#lib/chess/position.ts';
	import type { Fen, SquareName } from '#lib/chess/types.ts';
	import Face from '#lib/faces/Face.svelte';
	import type { Mood } from '#lib/faces/render.ts';
	import { playerRating } from '#lib/store/rating.ts';
	import Button from '#lib/ui/Button.svelte';
	import GameRow from '#lib/ui/GameRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import { summarize } from '#lib/ui/games.ts';
	import { library } from './library.svelte.ts';
	import { rematchOf } from './play/rematch.ts';

	const games = $derived(library.games);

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

	/** A spread of the ladder, weakest to strongest. */
	const featured = ['pip', 'otto', 'bram', 'felix', 'dante', 'sasha', 'vega'].flatMap(
		(id) => botById(id) ?? []
	);
	const play = resolve('/play');

	/**
	 * Who greets you: the bot you last finished a game against, offering a rematch, or Caissa
	 * before there is one.
	 */
	const hero = $derived.by(() => {
		if (!games) return null;
		const last = games.find((g) => g.result && g.result.termination !== 'aborted');
		const row = last ? summarize(last) : null;
		const bot = row?.opponent.kind === 'bot' ? botById(row.opponent.botId) : undefined;
		if (!last || !row || !bot) {
			return {
				kind: 'caissa' as const,
				line:
					games.length === 0
						? 'Hi, I’m Caissa. Pick a bot to play and I’ll coach you through the game.'
						: 'Welcome back. Pick a bot, and I’ll be watching your moves.'
			};
		}
		const outcome = row.outcome;
		const said =
			outcome === 'won' ? bot.lines.lose : outcome === 'lost' ? bot.lines.win : bot.lines.draw;
		const mood: Mood = outcome === 'won' ? 'pleased' : outcome === 'lost' ? 'smug' : 'neutral';
		return { kind: 'bot' as const, bot, game: last, mood, line: `${said} Rematch?` };
	});
</script>

<Page title="Home" hideTitle wide>
	<div class="home">
		{#if hero}
			<section class="panel hero" aria-label="Welcome">
				{#if hero.kind === 'caissa'}
					<Face spec={CAISSA_FACE} mood="pleased" size={96} />
					<div class="hero-copy">
						<p class="said">{hero.line}</p>
						<p class="who"><strong>Caissa</strong> <span>Your coach</span></p>
						<div class="hero-actions">
							<Button variant="primary" href={play} icon="pawn">Play a bot</Button>
							<Button href={resolve('/analysis')} icon="analysis">Analysis board</Button>
						</div>
					</div>
				{:else}
					<Face spec={faceOf(hero.bot)} mood={hero.mood} size={96} />
					<div class="hero-copy">
						<p class="said">{hero.line}</p>
						<p class="who">
							<strong>{hero.bot.name}</strong> <span class="tabular">{hero.bot.rating}</span>
						</p>
						<div class="hero-actions">
							<Button variant="primary" icon="pawn" onclick={() => rematchOf(hero.game)}>
								Rematch {hero.bot.name}
							</Button>
							<Button href={play}>Choose a bot</Button>
						</div>
					</div>
				{/if}
			</section>
		{/if}

		<section class="panel play" aria-labelledby="play-title">
			<div class="bots-head">
				<h2 id="play-title">Bots</h2>
				<a href={play} class="tabular">{BOTS.length} bots</a>
			</div>
			<ul class="bots">
				{#each featured as bot (bot.id)}
					<li>
						<a href="{play}?opponent={bot.id}" title="{bot.name} {bot.rating}">
							<Face spec={faceOf(bot)} size={48} />
							<span class="bot-name">{bot.name}</span>
							<span class="bot-rating tabular">{bot.rating}</span>
						</a>
					</li>
				{/each}
			</ul>
			<div class="actions">
				<Button href="{play}?opponent=friend" icon="handshake" block>
					Play a friend on this device
				</Button>
				<Button variant="ghost" href={resolve('/analysis')} icon="analysis" block>
					Analysis board
				</Button>
			</div>
		</section>

		<div class="side">
			<section class="panel friend" aria-labelledby="friend-title">
				<h2 id="friend-title">Play a friend</h2>
				<p class="meta">
					You both agree on the sides, the clock and the aids before the first move.
				</p>
				<Button href={resolve('/friend')} icon="link" block>Create invite link</Button>
			</section>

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
				<a class="panel continue" href={library.continueHref(ongoing, ongoingView.href)}>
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
					<div class="empty">
						<Face spec={CAISSA_FACE} size={40} />
						<p>No games yet. Each game you finish shows up here, ready for review.</p>
					</div>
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

	.friend {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4);
	}

	.friend .meta {
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.hero {
		display: flex;
		align-items: center;
		gap: var(--space-5);
		padding: var(--space-5);
	}

	.hero-copy {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-3);
	}

	.said {
		position: relative;
		max-width: 46ch;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-lg);
		background: var(--surface-2);
		font-size: var(--text-lg);
		line-height: 1.4;
	}

	/* The tail points at the face beside it. */
	.said::before {
		content: '';
		position: absolute;
		top: 1rem;
		left: -6px;
		width: 0.625rem;
		height: 0.625rem;
		background: var(--surface-2);
		border: 1px solid var(--border-strong);
		border-top: 0;
		border-right: 0;
		rotate: 45deg;
	}

	.who strong {
		font-size: var(--text-lg);
	}

	.who span {
		margin-left: var(--space-1);
		color: var(--text-muted);
	}

	.hero-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.actions {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding-top: var(--space-4);
		border-top: 1px solid var(--border);
	}

	.bots-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	.bots-head a {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: 600;
		text-decoration: none;
	}

	.eyebrow {
		font-size: var(--text-sm);
		font-weight: 600;
		color: var(--text-muted);
	}

	.bots {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(4.5rem, 1fr));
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

	/* Rows part from the text on, past the face. */
	.recent li + li::before {
		content: '';
		display: block;
		height: 1px;
		margin-left: calc(var(--space-4) + 36px + var(--space-3));
		background: var(--border);
	}

	.empty {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-4) var(--space-4);
		color: var(--text-muted);
	}

	@media (max-width: 599px) {
		.hero {
			flex-direction: column;
			align-items: flex-start;
			gap: var(--space-4);
			padding: var(--space-4);
		}

		.hero :global(.face) {
			width: 72px;
			height: 72px;
		}

		.said::before {
			top: -6px;
			left: 1.75rem;
			border-top: 1px solid var(--border-strong);
			border-bottom: 0;
		}
	}

	@media (min-width: 900px) {
		.home {
			grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
			gap: var(--space-5);
		}

		.hero {
			grid-column: 1 / -1;
		}

		.side {
			gap: var(--space-5);
		}

		.play {
			padding: var(--space-5);
		}
	}
</style>
