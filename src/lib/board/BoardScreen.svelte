<!--
	@component
	The layout of every screen built round a board: a game, a review, a puzzle and the analysis
	board. Each region has one box, fixed for the screen's life, so nothing a screen says or
	offers moves the board or the controls.

	On a phone, top to bottom, under the nav bar or the status bar:
	- `speech`: who speaks, over the board, taking the height the rows leave, at least a small
	  bubble's and the room over it: a game's voices, the coach, or the engine's lines;
	- `opponent`: a slim row over the board, such as the upper player's;
	- `board`: a square as wide as the screen, or as the height left allows;
	- `evaluation`: its row, when shown;
	- `own`: a slim row under the board, such as the lower player's;
	- `strip`: one row, such as the moves;
	- `actions`: a row of what to do on the move on the board, such as a review's Best and
	  Retry, in place of `own`, taking its height and some of the controls';
	- `controls`: the toolbar, or the choice that stands in for it;
	then the home indicator, or the tab bar on a tab's screen. Every block but the board keeps to
	one side gutter, `--gutter`. The rows under the board come to the same height on every screen,
	so every board screen at the same size draws the same board in the same place. Without
	`phoneBoard`, only the message area, as tall as the screen leaves, and the controls.

	On a wider screen the board stands between the two bars, with room over the upper bar and a
	gutter to its left for the evaluation bar. Beside it a card as
	tall as the screen allows holds Back, when the screen's nav bar offers one, and `head`, then
	`panel` filling the height left, then `message` and `controls`, each of a fixed height:
	`--desk-message` and `--desk-controls`, set by the screen. With `messageFirst` the message
	stands under the head, over the panel. Without `message` the panel takes its height as well,
	as a review's summary does.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { screenBack } from '#lib/ui/back.svelte.ts';

	interface Props {
		/** Which screen this is, named in `data-board-screen`. */
		screen: 'game' | 'review' | 'puzzle' | 'analysis';
		/** Whether a nav bar stands over the screen on a phone. */
		nav?: boolean;
		/**
		 * Whether a phone shows the board, with its rows. Without it the message area takes the
		 * height over the controls, as a review's summary does.
		 */
		phoneBoard?: boolean;
		/** The upper player's bar, or on a phone any slim row over the board. */
		opponent?: Snippet;
		/** The lower player's bar, or on a phone any slim row under the board. */
		own?: Snippet;
		/** The evaluation bar, when the screen shows one. */
		evaluation?: Snippet;
		board: Snippet;
		/** A phone's row under the lower bar. */
		strip?: Snippet;
		/** A phone's row of what to do on the move on the board, in place of `own`. */
		actions?: Snippet;
		/** What is said: a wider screen's message area, or a phone's without a board. */
		message?: Snippet;
		/**
		 * The toolbar. A phone's board screen under the tab bar has none: the tab bar stands where
		 * it would, as tall.
		 */
		controls?: Snippet;
		/** Who speaks, over a phone's board. */
		speech?: Snippet;
		/** Whether a wider screen's message stands under the head, over the panel. */
		messageFirst?: boolean;
		/** The top of the card beside the board, on a wider screen. */
		head?: Snippet;
		/** What fills the card between its head and the message, on a wider screen. */
		panel?: Snippet;
		/** Attributes for the screen's root, such as `data-` ones for the tests. */
		[data: `data-${string}`]: string | boolean | undefined;
	}

	let {
		screen,
		nav = true,
		phoneBoard = true,
		opponent,
		own,
		evaluation,
		board,
		strip,
		actions,
		message,
		controls,
		speech,
		messageFirst = false,
		head,
		panel,
		...data
	}: Props = $props();

	const wide = new MediaQuery('(min-width: 760px)');
</script>

<div class="board-screen {screen}" data-board-screen={screen} {...data}>
	{#if wide.current}
		<div class="stage">
			<div class="board-col">
				<div class="bar" data-region="opponent">{@render opponent?.()}</div>
				<div class="board-row" data-region="board">
					{#if evaluation}<div class="evaluation">{@render evaluation()}</div>{/if}
					{@render board()}
				</div>
				<div class="bar" data-region="own">{@render own?.()}</div>
			</div>
			<aside class="side card" data-region="side">
				{#if head || screenBack.go}
					<header class="head">
						{#if screenBack.go}
							<span class="back">
								<IconButton icon="prev" label="Back" onclick={screenBack.go} />
							</span>
						{/if}
						{@render head?.()}
					</header>
				{/if}
				{#if message && messageFirst}
					<div class="message first" data-region="message">{@render message()}</div>
				{/if}
				<div class="panel">{@render panel?.()}</div>
				{#if message && !messageFirst}
					<div class="message" data-region="message">{@render message()}</div>
				{/if}
				<div class="controls" data-region="controls">{@render controls?.()}</div>
			</aside>
		</div>
	{:else if phoneBoard}
		<div class="column speaking" class:nav class:evaluated={!!evaluation}>
			<div class="speech" data-region="speech" data-gutter>{@render speech?.()}</div>
			{#if opponent}
				<div class="slim" data-region="opponent" data-gutter>{@render opponent()}</div>
			{/if}
			<div class="board-row" data-region="board">{@render board()}</div>
			{#if evaluation}
				<div class="evaluation under" data-gutter>{@render evaluation()}</div>
			{/if}
			{#if own}<div class="slim" data-region="own" data-gutter>{@render own()}</div>{/if}
			{#if strip}<div class="strip" data-region="strip" data-gutter>{@render strip()}</div>{/if}
			{#if actions}
				<div class="actions" data-region="actions" data-gutter>{@render actions()}</div>
			{/if}
			{#if controls}
				<div class="controls" data-region="controls" data-gutter>{@render controls()}</div>
			{/if}
		</div>
	{:else}
		<div class="column" class:nav>
			<div class="message" data-region="message">{@render message?.()}</div>
			<div class="controls" data-region="controls">{@render controls?.()}</div>
		</div>
	{/if}
</div>

<style>
	.board-screen {
		--bar: 3.25rem;
		container-type: inline-size;
	}

	.bar {
		position: relative;
		display: flex;
		align-items: center;
		min-width: 0;
	}

	.bar > :global(*) {
		flex: 1;
		min-width: 0;
	}

	.board-row {
		position: relative;
		min-width: 0;
	}

	/* Positioned, to hold in place what fades out of it as the rest closes up. */
	.message {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}

	/* One row, as tall as the box, which what stands in it fills. */
	.controls {
		position: relative;
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		min-width: 0;
	}

	/*
	 * Phone. The column fills the screen between its chrome exactly: the nav bar or the status
	 * bar above, the home indicator or the tab bar below.
	 */
	.column {
		--controls: 4.25rem;
		--eval-row: calc(18px + var(--space-2));
		--above: var(--status-bar);
		--below: calc(var(--tabbar-height) + var(--safe-bottom));
		/*
		 * Under a tab's screen the tab bar stands where the controls would, as tall, which the one
		 * board screen that is a tab has none of, so every board screen sets aside the same height.
		 */
		--size: min(100cqw, var(--app-height) - var(--above) - var(--safe-bottom) - var(--rows));
		display: flex;
		flex-direction: column;
		height: calc(var(--app-height) - var(--below));
		padding-top: var(--above);
	}

	.column.nav {
		--above: calc(var(--status-bar) + var(--navbar-height));
	}

	/* A pushed screen has no tab bar under it, only the home indicator. */
	:global(.shell.pushed) .column {
		--below: var(--safe-bottom);
		height: var(--app-height);
		padding-bottom: var(--safe-bottom);
	}

	.column > * {
		flex: none;
	}

	.column .evaluation {
		padding: 0 var(--space-3);
	}

	.column .evaluation.under {
		height: var(--eval-row);
		padding-top: var(--space-2);
	}

	/*
	 * On a short phone a game's evaluation row takes its height from the rows round it, so the
	 * board still runs from edge to edge: the slim rows as tall as a clock, the controls as tall
	 * as a tool, and the bar close under the board.
	 */
	@media (max-height: 700px) {
		.column.speaking.evaluated {
			--slim: 2rem;
			--controls: 3.25rem;
			--eval-row: calc(18px + var(--space-half));
		}

		.column.speaking.evaluated .evaluation.under {
			padding-top: var(--space-half);
		}
	}

	.column .board-row {
		--board-radius: 0;
		align-self: center;
		width: var(--size);
	}

	.column .strip {
		display: flex;
		align-items: center;
		height: var(--strip);
		padding-inline: var(--space-1);
	}

	/* Without a board, what is said takes the height over the controls. */
	.column .message {
		flex: 1 1 0;
		padding: var(--space-1) var(--space-3);
	}

	.column .controls {
		height: var(--controls);
		padding: var(--space-1) var(--space-2) var(--space-2);
	}

	/*
	 * A phone's board screen: rows of fixed heights round the board, and the voices over them
	 * taking what is left. The board is as wide as the screen while the rows and one bubble fit
	 * under the nav bar; a taller screen gives the rest to the voices, for a second bubble.
	 */
	.column.speaking {
		--gutter: var(--space-4);
		--slim: 2.25rem;
		--strip: 2.75rem;
		--controls: 3.5rem;
		/* The least height of the voices: room under the nav bar, and a bubble at its smallest. */
		--voices: calc(var(--space-3) + 3.5rem);
		--eval-h: 0px;
		--rows: calc(2 * var(--slim) + var(--strip) + var(--controls) + var(--voices) + var(--eval-h));
		overflow: clip;
	}

	.column.speaking.evaluated {
		--eval-h: var(--eval-row);
	}

	.speaking > [data-gutter] {
		padding-inline: var(--gutter);
	}

	.speaking .speech {
		flex: 1 1 0;
		min-height: var(--voices);
		padding-top: var(--space-3);
	}

	.speaking .slim {
		display: flex;
		align-items: center;
		height: var(--slim);
	}

	.speaking .slim > :global(*) {
		flex: 1;
		min-width: 0;
	}

	/* A move cut by an end of the strip fades out whole, rather than showing a sliver. */
	.speaking .strip {
		--edge-fade: 2.5rem;
	}

	.speaking .controls {
		padding-block: 0;
	}

	/*
	 * A row of what to do on the move takes the slim row's height and what the controls give up
	 * for it, so the rows under the board come to the same height on every screen.
	 */
	.speaking:has(> .actions) {
		--keys: 3rem;
	}

	.speaking .actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		height: calc(var(--slim) + var(--controls) - var(--keys));
	}

	.speaking .actions + .controls {
		height: var(--keys);
	}

	/*
	 * Wider. The board between its bars, room over the top bar, a gutter either side for an
	 * evaluation bar, and beside it all the card, as tall.
	 */
	.stage {
		--pad: var(--space-5);
		--say: var(--space-6);
		/* The width the screen lays out in. */
		--room: 100cqw;
		/*
		 * The margins either side, narrower on a narrower screen, and the card beside the board,
		 * as narrow as its contents allow, so the board keeps a sensible size down to where the
		 * phone's layout takes over; it grows no faster than the screen does.
		 */
		--inline: clamp(var(--space-2), 1.6cqw, var(--space-5));
		--side: clamp(15.5rem, 0.3 * var(--room), 23rem);
		--gap: var(--space-3);
		/* The left margin, with room for the evaluation bar. */
		--gutter: calc(var(--inline) + var(--eval-gutter));
		--column: calc(var(--size) + 2 * var(--bar) + 2 * var(--space-2));
		/* The height under the room over the top bar, which the card fills. */
		--tall: calc(var(--app-height) - 2 * var(--pad) - var(--say));
		--size: min(
			var(--room) - var(--side) - var(--gap) - var(--gutter) - var(--inline),
			var(--tall) - 2 * var(--bar) - 2 * var(--space-2)
		);
		--message: var(--desk-message, 10rem);
		display: grid;
		grid-template-columns: var(--size) var(--side);
		justify-content: center;
		align-items: start;
		gap: var(--gap);
		padding: calc(var(--pad) + var(--say)) var(--inline) var(--pad) var(--gutter);
		min-height: var(--app-height);
	}

	/*
	 * Under the width where the sidebar takes over from the rail, the screen lays out in no more
	 * than the sidebar leaves there, so the board keeps its size across the change rather than
	 * shrinking by the sidebar's extra width; what is left over goes to the margins.
	 */
	@media (max-width: 1199px) {
		.stage {
			--room: min(100cqw, 1200px - var(--sidebar-width));
		}
	}

	/*
	 * A board in the same place on the screens either side of a change stays put through it. A
	 * swipe back moves it with the rest of the screen, under the finger.
	 */
	:global(:root[data-navigation]:not([data-navigation^='swipe'])) .board-col {
		view-transition-name: board;
	}

	.board-col {
		display: grid;
		grid-template-rows: var(--bar) var(--size) var(--bar);
		gap: var(--space-2);
	}

	.stage .evaluation {
		position: absolute;
		inset: 0 calc(100% + var(--space-2)) 0 auto;
	}

	/* As tall as the board and its bars, or taller beside a board narrowed by the width. */
	.side {
		display: flex;
		flex-direction: column;
		height: var(--tall);
		overflow: clip;
	}

	.side > * {
		flex: none;
	}

	.head {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 3.5rem;
		padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4);
		border-bottom: 1px solid var(--border);
	}

	/* The last of two or more items, Back aside, sits at the far end. */
	.head > :global(:last-child:not(:first-child, .back, .back + *)) {
		margin-left: auto;
	}

	.back {
		display: flex;
		margin-left: calc(-1 * var(--space-2));
	}

	.panel {
		flex: 1 1 0;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}

	.side .message {
		height: var(--message);
		padding: var(--space-3);
		border-top: 1px solid var(--border);
	}

	.side .message.first {
		border-top: 0;
		border-bottom: 1px solid var(--border);
	}

	.side .controls {
		height: var(--desk-controls, 4.5rem);
		padding: var(--space-2);
		border-top: 1px solid var(--border);
	}

	/* On a tall screen the card goes under the board. */
	@media (max-aspect-ratio: 5/6) {
		.stage {
			--side-height: 22rem;
			--size: min(
				var(--room) - var(--gutter) - var(--inline),
				var(--tall) - 2 * var(--bar) - 2 * var(--space-2) - var(--gap) - var(--side-height)
			);
			grid-template-columns: var(--size);
		}

		.side {
			height: max(var(--side-height), var(--tall) - var(--column) - var(--gap));
		}

		/* Over the panel, the message keeps to a few lines, so the panel keeps room of its own. */
		.side .message.first {
			height: min(var(--message), 5.5rem);
		}
	}
</style>
