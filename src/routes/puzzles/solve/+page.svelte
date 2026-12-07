<script lang="ts" module>
	import { CATALOG, shardLoader } from '#lib/puzzles/catalog.ts';

	/** Shards stay parsed for the page's life, across visits to this screen. */
	const load = shardLoader(CATALOG);
</script>

<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery } from 'svelte/reactivity';
	import type { DrawShape } from '@lichess-org/chessground/draw';
	import { parseSquare } from 'chessops/util';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Board from '#lib/board/Board.svelte';
	import BoardScreen from '#lib/board/BoardScreen.svelte';
	import { coachShapes } from '#lib/board/overlays.ts';
	import { START_FEN, positionOf, sanOf } from '#lib/chess/position.ts';
	import type { Color, SquareName, Uci } from '#lib/chess/types.ts';
	import type { CoachTone } from '#lib/coach/index.ts';
	import { ownFaceSpec } from '#lib/faces/own.ts';
	import { MoveTyping, useShortcuts } from '#lib/keys/shortcuts.svelte.ts';
	import TypedMove from '#lib/keys/TypedMove.svelte';
	import { countOf } from '#lib/puzzles/catalog.ts';
	import { ratingChange, streakOf } from '#lib/puzzles/rating.ts';
	import { solverOf } from '#lib/puzzles/solve.ts';
	import { amend } from '#lib/shell/navigate.ts';
	import { SCREEN_MOTION } from '#lib/shell/screens.ts';
	import { themeLabel } from '#lib/puzzles/themes.ts';
	import { PuzzleTrainer } from '#lib/puzzles/trainer.svelte.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import { playSound, soundForMove } from '#lib/sound/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import CoachBubble from '#lib/ui/CoachBubble.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import MoveList from '#lib/ui/MoveList.svelte';
	import NavBar from '#lib/ui/NavBar.svelte';
	import PlayerBar from '#lib/ui/PlayerBar.svelte';
	import Toolbar, { type Tool } from '#lib/ui/Toolbar.svelte';
	import { markShape, type MoveMark } from '#lib/ui/classes.ts';
	import { getStore } from '../../store.ts';
	import Results from '../Results.svelte';
	import Score, { signed } from '../Score.svelte';

	const desktop = new MediaQuery('(min-width: 760px)');
	const hub = resolve('/puzzles');

	/** The theme the address asks for: none, or one the catalog lacks, is the mix. */
	const asked = page.url.searchParams.get('theme');
	/** The puzzle the address names, which shows as it was left: the one on the board, kept there. */
	const named = new URL(location.href).searchParams.get('puzzle');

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
		void trainer.start(asked && countOf(CATALOG, asked) > 0 ? asked : null, named);
		return () => trainer.dispose();
	});

	// The address names the puzzle on the board, so Back from its analysis and a reload return to it.
	$effect(() => {
		const id = trainer.record?.puzzle.id;
		if (!id) return;
		untrack(() => {
			const url = new URL(location.href);
			if (url.searchParams.get('puzzle') === id) return;
			url.searchParams.set('puzzle', id);
			void amend(url);
		});
	});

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

	/**
	 * A hint counts the puzzle as missed, so while the puzzle still counts the first ask only
	 * says so, and a second takes the hint. Where the ask stands: the puzzle and its progress.
	 */
	let hintAsked = $state<{ id: string; progress: number } | null>(null);
	const warned = $derived(
		!!record &&
			!record.result &&
			hintAsked?.id === record.puzzle.id &&
			hintAsked.progress === record.progress
	);

	function hint() {
		if (!record || !trainer.canMove) return;
		if (!record.result && !warned)
			return void (hintAsked = { id: record.puzzle.id, progress: record.progress });
		trainer.showHint();
	}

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
		if (lastClass && lastMove)
			out.push(markShape(lastMove[1], lastClass === 'miss' ? 'incorrect' : 'correct', orientation));
		return out;
	});

	/** The moves played from the puzzle's position, the opponent's first, for a phone's strip. */
	const lineMoves = $derived.by(() => {
		if (!record) return [];
		const ucis = [...record.puzzle.moves.slice(0, record.progress)];
		if (trainer.extra) ucis.push(trainer.extra);
		return ucis.map((uci, i) => ({ san: sanOf(trainer.line[i]!, uci) }));
	});
	const startFields = $derived((puzzle?.fen ?? START_FEN).split(' '));

	/** The player's latest move, in the notation the coach names it by. */
	const playedSan = $derived.by(() => {
		if (!record) return '';
		const line = trainer.line;
		if (trainer.extra) return sanOf(line.at(-2)!, trainer.extra);
		// The player's moves are the solution's odd ones; the opponent's open it.
		const at = record.progress - 1 - (record.progress % 2);
		const uci = record.puzzle.moves[at];
		return at >= 1 && uci ? sanOf(line[at]!, uci) : '';
	});

	const rating = $derived(trainer.known ? Math.round(trainer.rating.rating) : null);
	const change = $derived(record && done ? ratingChange(trainer.rating, record.puzzle.id) : null);
	const streak = $derived(streakOf(trainer.rating));
	const side = $derived(solver === 'white' ? 'White' : 'Black');

	const note = $derived.by(
		(): { tone: CoachTone; headline: string; body: string; mark?: MoveMark | Color } => {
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
			if (warned)
				return {
					tone: 'warning',
					headline: 'A hint counts as a miss.',
					body: 'Ask again to see it.'
				};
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
					return {
						tone: 'neutral',
						headline: 'Your turn',
						body: `Find the best move for ${side}.`,
						mark: solver
					};
				case 'retry':
					return {
						tone: 'neutral',
						headline: 'Try again',
						body: `Find the best move for ${side}.`,
						mark: solver
					};
				case 'right':
					return {
						tone: 'praise',
						headline: `${playedSan} is correct`,
						body: 'Keep going.',
						mark: 'correct'
					};
				case 'wrong':
					return {
						tone: 'alarm',
						headline: `${playedSan} is incorrect`,
						body: 'Don’t give up. Retry, or see the solution.',
						mark: 'incorrect'
					};
				case 'solved':
					return record?.result?.win
						? { tone: 'praise', headline: 'Solved!', body: after, mark: 'correct' }
						: { tone: 'neutral', headline: 'Puzzle complete', body: after };
				case 'shown':
					return { tone: 'neutral', headline: 'Solution shown', body: after };
			}
		}
	);

	/** The analysis board on the puzzle, from before the opponent's first move to the board. */
	const analyse = $derived.by(() => {
		if (!record) return resolve('/puzzles/analysis');
		const moves = [...record.puzzle.moves.slice(0, record.progress)];
		if (trainer.extra) moves.push(trainer.extra);
		const query = new URLSearchParams({
			fen: record.puzzle.fen,
			moves: moves.join(','),
			orientation: solver,
			puzzle: record.puzzle.id
		});
		return `${resolve('/puzzles/analysis')}?${query}`;
	});

	/** Analysis shows the engine's best move, so it waits until the puzzle no longer counts. */
	const canAnalyse = $derived(!!record?.result);

	const tools = $derived<Tool[]>([
		{
			icon: 'hint',
			label: 'Hint',
			onclick: hint,
			disabled: !trainer.canMove || trainer.hint >= 2,
			on: warned
		},
		{
			icon: 'eye',
			label: 'Solution',
			onclick: () => trainer.showSolution(),
			disabled: !playing || done
		},
		{ icon: 'flip', label: 'Flip', onclick: flip },
		{ icon: 'analysis', label: 'Analyse', href: analyse, disabled: !canAnalyse }
	]);

	/** The choice that stands in for the tools, named so a different one fades in over the last. */
	const choice = $derived.by(() => {
		if (trainer.phase.kind === 'unavailable' || trainer.phase.kind === 'exhausted')
			return trainer.phase.kind;
		if (!playing) return null;
		if (trainer.feedback === 'wrong') return 'wrong';
		return done ? 'done' : null;
	});

	/** Trains the mix from the next puzzle on, and says so in the address for a reload. */
	/**
	 * Deals another puzzle as the screen cross-fades from the last, as one screen swaps for
	 * another of its kind: the board, its orientation included, never changes in one frame, and
	 * no piece moves across it.
	 */
	function swap(change: () => Promise<void>) {
		const root = document.documentElement;
		if (!document.startViewTransition || prefersReducedMotion.current || root.dataset.navigation)
			return void change();
		const motion = SCREEN_MOTION[desktop.current ? 'desktop' : 'phone'].swap;
		root.dataset.navigation = motion;
		const transition = document.startViewTransition(async () => {
			await change();
			await tick();
		});
		void transition.finished.finally(() => {
			if (root.dataset.navigation === motion) delete root.dataset.navigation;
		});
	}

	const next = () => swap(() => trainer.next());

	function mix() {
		void amend(resolve('/puzzles/solve'));
		swap(() => trainer.train(null));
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
			hint: { run: hint, when: () => trainer.canMove && trainer.hint < 2 },
			nextPuzzle: { run: next, when: () => done }
		}
	});
</script>

<svelte:head><title>{label} · Puzzles · caissa</title></svelte:head>

<NavBar title={label} parent={hub} />

<!-- As in a game: the solver is you, the other side is the puzzle, rated once it is done. -->
{#snippet bar(color: Color)}
	{@const you = color === solver}
	<PlayerBar
		name={you ? settings.current.playerName : 'Puzzle'}
		rating={you ? rating : done && puzzle ? puzzle.rating : null}
		face={you ? ownFaceSpec(settings.current.face) : null}
		icon={you ? undefined : 'puzzle'}
		{color}
		{fen}
		captures={false}
		active={playing && fen.split(' ')[1] === color[0]}
	/>
{/snippet}

<!-- Where the puzzle comes from, once it no longer counts. -->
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

{#snippet decision()}
	{@const size = desktop.current ? 'md' : 'lg'}
	{#if choice === 'unavailable'}
		<Button variant="primary" {size} icon="undo" onclick={() => void trainer.deal()}>
			Try again
		</Button>
	{:else if choice === 'exhausted'}
		{#if trainer.theme !== null}
			<Button {size} icon="puzzle" onclick={mix}>Healthy mix</Button>
		{/if}
		<Button variant="primary" {size} icon="puzzle" href={hub}>Themes</Button>
	{:else if choice === 'wrong'}
		<Button {size} icon="eye" onclick={() => trainer.showSolution()}>Solution</Button>
		<Button variant="danger-solid" {size} icon="undo" onclick={() => trainer.retry()}>Retry</Button>
	{:else if choice === 'done'}
		<Button {size} icon="analysis" href={analyse}>Analyse</Button>
		<Button variant="primary" {size} icon="next" onclick={next}>Next puzzle</Button>
	{/if}
{/snippet}

{#snippet topBar()}{@render bar(orientation === 'white' ? 'black' : 'white')}{/snippet}
{#snippet ownBar()}{@render bar(orientation)}{/snippet}

<!-- On a phone, under the board: the player's standing, their rating and the latest results. -->
{#snippet standingRow()}
	<div class="standing-row">
		<Results records={trainer.records} {streak} />
		<Score {rating} {change} icon />
	</div>
{/snippet}

<!-- The moves played from the puzzle's position, the one on the board in the middle. -->
{#snippet movesStrip()}
	<div class="moves" inert>
		<MoveList
			moves={lineMoves}
			ply={lineMoves.length}
			firstColor={startFields[1] === 'b' ? 'black' : 'white'}
			firstMoveNumber={Number(startFields[5])}
		/>
	</div>
{/snippet}

{#snippet coach(variant: 'card' | 'board')}
	<CoachBubble
		tone={note.tone}
		headline={note.headline}
		mover={solver}
		body={note.body || undefined}
		mark={note.mark}
		{variant}
		faceSize={48}
		actions={variant === 'board' && done ? about : undefined}
	/>
{/snippet}

{#snippet phoneCoach()}{@render coach('board')}{/snippet}

<!--
	The puzzle on the board, and whether it waits for the player's move, for the end-to-end tests.
	On a phone the coach speaks over the board, and under it come the player's standing, the moves
	and the tools.
-->
<BoardScreen
	screen="puzzle"
	data-puzzle={puzzle?.id}
	data-ready={trainer.canMove}
	opponent={desktop.current ? topBar : undefined}
	own={desktop.current ? ownBar : standingRow}
	speech={phoneCoach}
	strip={movesStrip}
	--desk-controls="4.75rem"
>
	{#snippet board()}
		<div class="board" class:empty={!puzzle}>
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

	{#snippet message()}{@render coach('card')}{/snippet}

	{#snippet controls()}
		<Toolbar
			label="Puzzle controls"
			{tools}
			variant="tile"
			decision={choice ? decision : undefined}
			decisionKey={choice ?? undefined}
		/>
	{/snippet}

	{#snippet head()}
		<h1>Puzzles</h1>
		<a class="theme" href={hub} aria-label="Theme: {label}">
			<Icon name="puzzle" size={18} />
			<span>{label}</span>
			<Icon name="chevron" size={16} />
		</a>
	{/snippet}

	{#snippet panel()}
		<section class="standing" aria-label="Your puzzle rating">
			<div class="standing-top">
				<Score {rating} {change} size="lg" />
				<span class="caption">Puzzle rating</span>
			</div>
			<Results records={trainer.records} {streak} />
			{@render about()}
		</section>
	{/snippet}
</BoardScreen>

<style>
	.board {
		position: relative;
		width: 100%;
	}

	/* Until the first puzzle comes, the board shows its squares and no pieces. */
	.empty :global(piece) {
		visibility: hidden;
	}

	.standing-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		min-width: 0;
	}

	.moves {
		display: flex;
		align-items: center;
		width: 100%;
		min-width: 0;
		height: 100%;
	}

	.about {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-2);
		color: var(--text-faint);
		font-size: var(--text-xs);
	}

	.about a {
		color: var(--text-muted);
		font-weight: var(--weight-medium);
	}

	h1 {
		font-size: var(--text-xl);
	}

	.theme {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
		min-height: 2.25rem;
		padding: 0 var(--space-2);
		border-radius: var(--radius-md);
		background: var(--surface-2);
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		text-decoration: none;
	}

	.theme span {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.theme :global(.icon:last-child) {
		color: var(--text-muted);
	}

	@media (hover: hover) {
		.theme:hover {
			background: var(--surface-3);
		}
	}

	.standing {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4);
	}

	.standing-top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.caption {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}
</style>
