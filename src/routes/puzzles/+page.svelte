<script lang="ts" module>
	import { CATALOG, shardLoader } from '#lib/puzzles/catalog.ts';

	/** Shards stay parsed for the page's life, across visits to this screen. */
	const load = shardLoader(CATALOG);
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { DrawShape } from '@lichess-org/chessground/draw';
	import { parseSquare } from 'chessops/util';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import { coachShapes } from '#lib/board/overlays.ts';
	import { START_FEN, positionOf, sanOf } from '#lib/chess/position.ts';
	import type { Color, SquareName, Uci } from '#lib/chess/types.ts';
	import type { CoachTone } from '#lib/coach/index.ts';
	import { MoveTyping, useShortcuts } from '#lib/keys/shortcuts.svelte.ts';
	import TypedMove from '#lib/keys/TypedMove.svelte';
	import { countOf } from '#lib/puzzles/catalog.ts';
	import { ratingChange, streakOf } from '#lib/puzzles/rating.ts';
	import { solverOf } from '#lib/puzzles/solve.ts';
	import { THEME_GROUPS, themeLabel } from '#lib/puzzles/themes.ts';
	import { PuzzleTrainer } from '#lib/puzzles/trainer.svelte.ts';
	import { playSound, soundForMove } from '#lib/sound/index.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import Button from '#lib/ui/Button.svelte';
	import CoachBubble from '#lib/ui/CoachBubble.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';
	import type { IconName } from '#lib/ui/icons.ts';
	import { ownFaceSpec } from '#lib/faces/own.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import PlayerBar from '#lib/ui/PlayerBar.svelte';
	import { getStore } from '../store.ts';

	const desktop = new MediaQuery('(min-width: 760px)');

	const trainer = new PuzzleTrainer({
		store: getStore(),
		catalog: CATALOG,
		load,
		random: Math.random,
		now: Date.now,
		sound: (sound) =>
			void playSound(typeof sound === 'string' ? sound : soundForMove(sound.fen, sound.uci))
	});

	onMount(() => {
		void trainer.start();
		return () => trainer.dispose();
	});

	let themesOpen = $state(false);
	/** The puzzle the player turned the board around on, away from the solver's side. */
	let flippedOn = $state<string | null>(null);

	const record = $derived(trainer.record);
	const puzzle = $derived(record?.puzzle ?? null);
	const solver = $derived<Color>(puzzle ? solverOf(puzzle) : 'white');
	const flipped = $derived(!!puzzle && flippedOn === puzzle.id);
	const flip = () => (flippedOn = flipped ? null : (puzzle?.id ?? null));
	const orientation = $derived<Color>(flipped ? (solver === 'white' ? 'black' : 'white') : solver);
	const fen = $derived(trainer.line.at(-1) ?? START_FEN);
	const playing = $derived(trainer.phase.kind === 'playing');
	const done = $derived(!!record?.done);
	const label = $derived(themeLabel(trainer.theme));

	const lastUci = $derived.by((): Uci | null => {
		if (!record) return null;
		return trainer.extra ?? record.puzzle.moves[record.progress - 1] ?? null;
	});
	const lastMove = $derived(
		lastUci ? ([lastUci.slice(0, 2), lastUci.slice(2, 4)] as [SquareName, SquareName]) : null
	);
	/** The player's last move: a miss off the solution, or the best move on it. */
	const lastClass = $derived.by((): MoveClass | null => {
		if (!record || !playing) return null;
		if (trainer.feedback === 'wrong') return 'miss';
		const theirs = trainer.extra !== null || record.progress % 2 === 0;
		return theirs && (trainer.feedback === 'right' || trainer.feedback === 'solved')
			? 'best'
			: null;
	});

	/** The move the hint is about: the solution's next one. */
	const hinted = $derived(
		record && trainer.hint > 0 && trainer.canMove ? record.puzzle.moves[record.progress]! : null
	);

	const shapes = $derived.by(() => {
		const out: DrawShape[] = [];
		if (hinted) {
			const [from, to] = [hinted.slice(0, 2), hinted.slice(2, 4)] as [SquareName, SquareName];
			out.push(
				...coachShapes(
					trainer.hint === 1
						? [{ kind: 'circle', square: from, brush: 'best' }]
						: [{ kind: 'arrow', from, to, brush: 'best' }]
				)
			);
		}
		if (lastClass && lastMove) out.push(annotationShape(lastMove[1], lastClass, orientation));
		return out;
	});

	const rating = $derived(Math.round(trainer.rating.rating));
	const change = $derived(record && done ? ratingChange(trainer.rating, record.puzzle.id) : null);
	const streak = $derived(streakOf(trainer.rating));
	/** The latest results, oldest first. */
	const recent = $derived(
		trainer.records
			.filter((r) => r.result)
			.slice(0, 10)
			.reverse()
	);
	const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
	const side = $derived(solver === 'white' ? 'White' : 'Black');

	const note = $derived.by((): { tone: CoachTone; headline: string; body: string } => {
		switch (trainer.phase.kind) {
			case 'loading':
				return { tone: 'neutral', headline: 'Finding a puzzle…', body: '' };
			case 'unavailable':
				return {
					tone: 'warning',
					headline: 'The puzzles didn’t load.',
					body: 'Puzzles near your rating download the first time you play them.'
				};
			case 'exhausted':
				return {
					tone: 'neutral',
					headline: `You’ve played every puzzle in ${label}.`,
					body: 'Pick another theme to go on.'
				};
		}
		if (hinted) {
			if (trainer.hint === 1) {
				const role = positionOf(fen).board.getRole(parseSquare(hinted.slice(0, 2))!);
				return { tone: 'neutral', headline: `Move your ${role ?? 'piece'}.`, body: '' };
			}
			return { tone: 'neutral', headline: `Play ${sanOf(fen, hinted)}.`, body: '' };
		}
		const after = change === null ? '' : `${signed(change)}, your puzzle rating is ${rating}.`;
		switch (trainer.feedback) {
			case 'start':
				return { tone: 'neutral', headline: 'Your turn', body: `Find the best move for ${side}.` };
			case 'retry':
				return { tone: 'neutral', headline: 'Try again', body: `Find the best move for ${side}.` };
			case 'right':
				return { tone: 'praise', headline: 'Best move!', body: 'Keep going.' };
			case 'wrong':
				return { tone: 'alarm', headline: 'That’s not the move.', body: '' };
			case 'solved':
				return record?.result?.win
					? { tone: 'praise', headline: 'Solved!', body: after }
					: { tone: 'neutral', headline: 'Puzzle complete', body: after };
			case 'shown':
				return { tone: 'neutral', headline: 'Solution shown', body: after };
		}
	});

	/** The analysis board on the puzzle, from before the opponent's first move to the board. */
	const analyse = $derived.by(() => {
		if (!record) return resolve('/analysis');
		const moves = [...record.puzzle.moves.slice(0, record.progress)];
		if (trainer.extra) moves.push(trainer.extra);
		const query = new URLSearchParams({
			fen: record.puzzle.fen,
			moves: moves.join(','),
			orientation: solver
		});
		return `${resolve('/analysis')}?${query}`;
	});
	/** Whether the player has a choice to make rather than tools: retry or the solution, or the next puzzle. */
	const deciding = $derived(
		trainer.phase.kind === 'unavailable' ||
			trainer.phase.kind === 'exhausted' ||
			(playing && (trainer.feedback === 'wrong' || done))
	);

	/** Analysis shows the engine's best move, so it waits until the puzzle no longer counts. */
	const canAnalyse = $derived(!!record?.result);

	const tools = $derived<
		{ icon: IconName; label: string; onclick: () => void; disabled?: boolean }[]
	>([
		{
			icon: 'hint',
			label: 'Hint',
			onclick: () => trainer.showHint(),
			disabled: !trainer.canMove || trainer.hint >= 2
		},
		{
			icon: 'eye',
			label: 'Solution',
			onclick: () => trainer.showSolution(),
			disabled: !playing || done
		},
		{ icon: 'flip', label: 'Flip', onclick: flip }
	]);

	function train(theme: string | null) {
		themesOpen = false;
		if (theme !== trainer.theme || !playing) void trainer.train(theme);
	}

	const typing = new MoveTyping(
		() => (trainer.canMove ? fen : null),
		(uci) => trainer.move(uci)
	);
	useShortcuts({
		screen: () => 'puzzle',
		typing,
		actions: {
			flip: { run: flip },
			hint: { run: () => trainer.showHint(), when: () => trainer.canMove && trainer.hint < 2 },
			nextPuzzle: { run: () => void trainer.next(), when: () => done }
		}
	});

	const fmt = new Intl.NumberFormat('en');
</script>

<svelte:head><title>Puzzles · caissa</title></svelte:head>

{#snippet themeButton()}
	<button
		type="button"
		class="theme"
		aria-haspopup="dialog"
		aria-label="Theme: {label}"
		onclick={() => (themesOpen = true)}
	>
		<Icon name="puzzle" size={18} />
		<span>{label}</span>
		<Icon name="chevron" size={16} />
	</button>
{/snippet}

{#snippet score()}
	<div class="score">
		<span class="rating tabular" aria-label="Puzzle rating {rating}">{rating}</span>
		{#if change !== null}
			<span class="change tabular" class:up={change > 0} class:down={change < 0}>
				{signed(change)}
			</span>
		{/if}
	</div>
{/snippet}

{#snippet history()}
	<div class="history">
		{#if streak > 1}<span class="streak tabular">{streak} in a row</span>{/if}
		<ol class="recent" aria-label="Latest puzzles">
			{#each recent as r (r.puzzle.id)}
				<li
					class:win={r.result?.win}
					title="{r.result?.win ? 'Solved' : 'Failed'}, rated {r.puzzle.rating}"
				>
					<Icon name={r.result?.win ? 'check' : 'close'} size={14} />
					<span class="visually-hidden">{r.result?.win ? 'Solved' : 'Failed'}</span>
				</li>
			{/each}
		</ol>
	</div>
{/snippet}

<!-- As in a game: the solver is you, the other side is the puzzle, rated once it is done. -->
{#snippet bar(color: Color)}
	{@const you = color === solver}
	<div class="bar">
		<PlayerBar
			name={you ? settings.current.playerName : 'Puzzle'}
			rating={you ? rating : done && puzzle ? puzzle.rating : null}
			face={you ? ownFaceSpec(settings.current.face) : null}
			{color}
			{fen}
			active={playing && fen.split(' ')[1] === color[0]}
		/>
	</div>
{/snippet}

{#snippet board()}
	<div class="board-wrap" class:empty={!puzzle}>
		<!-- A board of its own for each puzzle, which shows in place rather than moving from the last. -->
		{#key puzzle?.id}
			<Board
				{fen}
				line={trainer.line.length ? trainer.line : undefined}
				{orientation}
				movable={trainer.canMove ? solver : null}
				{lastMove}
				lastMoveClass={lastClass}
				{shapes}
				autoQueen={false}
				onmove={(uci) => trainer.move(uci)}
			/>
		{/key}
		<TypedMove {typing} />
	</div>
{/snippet}

{#snippet coach()}
	<CoachBubble tone={note.tone} headline={note.headline} body={note.body || undefined} />
{/snippet}

{#snippet about()}
	{#if puzzle && done}
		<p class="about">
			<a href="https://lichess.org/training/{puzzle.id}" target="_blank" rel="noopener">
				Puzzle {puzzle.id}
			</a>
			<span class="tabular">rated {puzzle.rating}</span>
			<span>{puzzle.themes.map(themeLabel).join(', ')}</span>
		</p>
	{/if}
{/snippet}

<!-- What the player can do now: a choice after a wrong move, the next puzzle once it is over. -->
{#snippet actions(size: 'md' | 'lg')}
	{#if trainer.phase.kind === 'unavailable'}
		<Button variant="primary" {size} icon="undo" onclick={() => void trainer.deal()}>
			Try again
		</Button>
	{:else if trainer.phase.kind === 'exhausted'}
		<Button variant="primary" {size} icon="puzzle" onclick={() => train(null)}>Healthy mix</Button>
	{:else if trainer.feedback === 'wrong'}
		<Button {size} icon="eye" onclick={() => trainer.showSolution()}>Solution</Button>
		<Button variant="primary" {size} icon="undo" onclick={() => trainer.retry()}>Retry</Button>
	{:else if done}
		<Button {size} icon="analysis" href={analyse}>Analyse</Button>
		<Button variant="primary" {size} icon="next" onclick={() => void trainer.next()}>
			Next puzzle
		</Button>
	{/if}
{/snippet}

{#snippet toolButtons(iconSize: number)}
	{#each tools as tool (tool.icon)}
		<button type="button" class="tool" disabled={tool.disabled} onclick={tool.onclick}>
			<Icon name={tool.icon} size={iconSize} />
			<span>{tool.label}</span>
		</button>
	{/each}
	{#if canAnalyse}
		<a class="tool" href={analyse}>
			<Icon name="analysis" size={iconSize} />
			<span>Analyse</span>
		</a>
	{:else}
		<button type="button" class="tool" disabled>
			<Icon name="analysis" size={iconSize} />
			<span>Analyse</span>
		</button>
	{/if}
{/snippet}

<!-- The puzzle on the board, and whether it waits for the player's move, for the end-to-end tests. -->
<div class="stage" data-puzzle={puzzle?.id} data-ready={trainer.canMove}>
	{#if desktop.current}
		<div class="trainer desktop board-stage">
			<div class="board-col">
				{@render bar(orientation === 'white' ? 'black' : 'white')}
				{@render board()}
				{@render bar(orientation)}
			</div>
			<aside class="side card" aria-label="Puzzle">
				<header class="head">
					<h1>Puzzles</h1>
					{@render themeButton()}
				</header>
				<section class="standing" aria-label="Your puzzle rating">
					<div class="standing-top">
						{@render score()}
						<span class="caption">Puzzle rating</span>
					</div>
					{@render history()}
				</section>
				<div class="coach-area">
					{@render coach()}
					{@render about()}
				</div>
				{#if deciding}
					<div class="decision">{@render actions('md')}</div>
				{:else}
					<div class="tools">{@render toolButtons(20)}</div>
				{/if}
			</aside>
		</div>
	{:else}
		<div class="trainer phone">
			<header class="top">
				{@render themeButton()}
				{@render score()}
			</header>
			{@render board()}
			<div class="strip">{@render history()}</div>
			<div class="coach-area">
				{@render coach()}
				{@render about()}
			</div>
			{#if deciding}
				<div class="decision">{@render actions('lg')}</div>
			{:else}
				<nav class="toolbar" aria-label="Puzzle controls">{@render toolButtons(24)}</nav>
			{/if}
		</div>
	{/if}
</div>

<Sheet bind:open={themesOpen} title="Themes">
	<div class="themes">
		<button
			type="button"
			class="choice"
			aria-pressed={trainer.theme === null}
			onclick={() => train(null)}
		>
			<span>{themeLabel(null)}</span>
			<span class="count tabular">{fmt.format(countOf(CATALOG, null))}</span>
		</button>
		{#each THEME_GROUPS as group (group.label)}
			<h3>{group.label}</h3>
			<div class="group">
				{#each group.themes.filter((t) => countOf(CATALOG, t) > 0) as theme (theme)}
					<button
						type="button"
						class="choice"
						aria-pressed={trainer.theme === theme}
						onclick={() => train(theme)}
					>
						<span>{themeLabel(theme)}</span>
						<span class="count tabular">{fmt.format(countOf(CATALOG, theme))}</span>
					</button>
				{/each}
			</div>
		{/each}
	</div>
</Sheet>

<style>
	.stage {
		container-type: inline-size;
	}

	.trainer {
		--bar: 3.25rem;
	}

	.board-wrap {
		position: relative;
		width: 100%;
		min-width: 0;
	}

	/* Until the first puzzle comes, the board shows its squares and no pieces. */
	.empty :global(piece) {
		visibility: hidden;
	}

	.theme {
		--icon-stroke: 2;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
		min-height: 2.25rem;
		padding: 0 var(--space-2);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--surface-2);
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: 650;
		cursor: pointer;
	}

	.theme span {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.theme :global(.icon:last-child) {
		rotate: 90deg;
		color: var(--text-muted);
	}

	@media (hover: hover) {
		.theme:hover {
			background: var(--surface-3);
		}
	}

	.score {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
	}

	.rating {
		font-weight: 750;
		line-height: var(--leading-none);
	}

	.change {
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		color: var(--text-muted);
	}

	.change.up {
		color: light-dark(var(--primary-edge), var(--primary));
	}

	.change.down {
		color: var(--danger);
	}

	.history {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
	}

	.streak {
		flex: none;
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: 650;
	}

	.recent {
		display: flex;
		gap: 3px;
		min-width: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		overflow: hidden;
	}

	.recent li {
		--icon-stroke: 2.75;
		flex: none;
		display: grid;
		place-items: center;
		width: 1.5rem;
		height: 1.5rem;
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--danger) 16%, transparent);
		color: var(--danger);
	}

	.recent li.win {
		background: color-mix(in srgb, var(--primary) 18%, transparent);
		color: light-dark(var(--primary-edge), var(--primary));
	}

	.about {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-2);
		margin-top: var(--space-2);
		color: var(--text-faint);
		font-size: var(--text-xs);
	}

	.about a {
		color: var(--text-muted);
		font-weight: 650;
	}

	.tool {
		--icon-stroke: 2.1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3px;
		min-width: 0;
		padding: var(--space-1) 0;
		border: 0;
		border-radius: var(--radius-lg);
		background: none;
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		text-decoration: none;
		cursor: pointer;
		transition:
			var(--transition-control),
			scale var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.tool:hover:not(:disabled) {
			background: var(--surface-2);
			color: var(--text);
		}
	}

	.tool:active:not(:disabled) {
		scale: 0.94;
	}

	.tool:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.decision {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: var(--space-2);
	}

	/* Desktop: the board between its bars, as in a game (`.board-stage` in app.css). */
	.bar {
		display: flex;
		align-items: center;
		min-width: 0;
	}

	.bar > :global(.player) {
		flex: 1;
	}

	.side {
		min-height: 22rem;
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
		border-bottom: 1px solid var(--border);
	}

	.head h1 {
		font-size: var(--text-xl);
	}

	.standing {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4);
		border-bottom: 1px solid var(--border);
	}

	.standing-top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.desktop .rating {
		font-size: var(--text-2xl);
	}

	.caption {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.desktop .history {
		min-height: 1.5rem;
	}

	.desktop .coach-area {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: var(--space-3);
	}

	.desktop .tools {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-1);
		padding: var(--space-2);
		border-top: 1px solid var(--border);
	}

	.desktop .tools .tool {
		min-height: 3.5rem;
		background: var(--surface-2);
	}

	@media (hover: hover) {
		.desktop .tools .tool:hover:not(:disabled) {
			background: var(--surface-3);
		}
	}

	.desktop .decision {
		padding: var(--space-3);
		border-top: 1px solid var(--border);
	}

	/*
	 * Phone: the board spans the screen between a bar for the theme and rating and the controls,
	 * and the coach's note takes the height left, so nothing scrolls.
	 */
	.phone {
		--strip: 2.75rem;
		--controls: 4.25rem;
		/* The least room the coach's note keeps under the board. */
		--note: 6rem;
		--size: min(
			100cqw,
			var(--app-height) - var(--status-bar) - var(--tabbar-height) - var(--safe-bottom) -
				var(--bar) - var(--strip) - var(--controls) - var(--note)
		);
		display: flex;
		flex-direction: column;
		height: calc(var(--app-height) - var(--tabbar-height) - var(--safe-bottom));
		padding-top: var(--status-bar);
	}

	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		height: var(--bar);
		padding: 0 var(--space-3);
	}

	.phone .rating {
		font-size: var(--text-xl);
	}

	.phone .board-wrap {
		--board-radius: 0;
		flex: none;
		align-self: center;
		width: var(--size);
	}

	.strip {
		display: flex;
		align-items: center;
		height: var(--strip);
		padding: 0 var(--space-3);
	}

	.phone .coach-area {
		flex: 1 1 0;
		min-height: 0;
		overflow-y: auto;
		padding: 0 var(--space-3);
	}

	.toolbar {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-1);
		height: var(--controls);
		padding: var(--space-1) var(--space-2) var(--space-2);
	}

	.phone .decision {
		height: var(--controls);
		align-items: center;
		padding: 0 var(--space-3);
	}

	.themes h3 {
		margin: var(--space-4) 0 var(--space-2);
		color: var(--text-faint);
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.group {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10.5rem, 1fr));
		gap: var(--space-1);
	}

	.choice {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		width: 100%;
		min-height: 2.75rem;
		padding: 0 var(--space-3);
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		background: var(--surface-2);
		color: var(--text);
		font-size: var(--text-md);
		font-weight: var(--weight-medium);
		text-align: left;
		cursor: pointer;
		transition: var(--transition-control);
	}

	.choice[aria-pressed='true'] {
		border-color: var(--primary);
		box-shadow: var(--ring-selected);
		background: var(--primary-soft);
	}

	@media (hover: hover) {
		.choice:hover:not([aria-pressed='true']) {
			background: var(--surface-3);
		}
	}

	.count {
		color: var(--text-faint);
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
	}
</style>
