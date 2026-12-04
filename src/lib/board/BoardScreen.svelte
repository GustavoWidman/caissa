<!--
	@component
	The layout of every screen built round a board: a game, a review, a puzzle and the analysis
	board. Each region has one box, fixed for the screen's life, so nothing a screen says or
	offers moves the board or the controls.

	On a phone, top to bottom, under the nav bar or the status bar:
	- `opponent`: the upper player's bar, `--bar` tall;
	- `evaluation`: the evaluation bar's row, while the screen shows one;
	- `board`: a square as wide as the screen, or as the height left allows;
	- `own`: the lower player's bar;
	- `strip`: one row under the board, such as the moves;
	- `message`: whatever the height left is, at least `--message-min`, holding what is said
	  (the coach, the bot, a prompt); it scrolls inside itself when that runs long;
	- `controls`: the toolbar, or the choice that stands in for it, `--controls` tall;
	then the home indicator, or the tab bar on a tab's screen. Without `phoneBoard`, only the
	message area and the controls.

	On a wider screen the board stands between the two bars, with room over the upper bar for
	what the opponent says and a gutter to its left for the evaluation bar. Beside it a card as
	tall holds `head`, then `panel` filling the height left, then `message` and `controls`, each
	of a fixed height: `--desk-message` and `--desk-controls`, set by the screen.

	The board's size comes from the space left once every other region has its height, so the
	same screen at the same size always draws the same board in the same place.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';

	interface Props {
		/** Which screen this is, named in `data-board-screen`. */
		screen: 'game' | 'review' | 'puzzle' | 'analysis';
		/** Whether a nav bar stands over the screen on a phone. */
		nav?: boolean;
		/** Whether a phone shows the player bars; a wider screen always keeps their rows. */
		phoneBars?: boolean;
		/**
		 * Whether a phone shows the board, with its bars, evaluation and strip. Without it the
		 * message area takes the height over the controls, as a review's summary does.
		 */
		phoneBoard?: boolean;
		opponent?: Snippet;
		own?: Snippet;
		/** The evaluation bar, when the screen shows one. */
		evaluation?: Snippet;
		board: Snippet;
		/** A phone's row under the lower bar. */
		strip?: Snippet;
		message: Snippet;
		controls: Snippet;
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
		phoneBars = true,
		phoneBoard = true,
		opponent,
		own,
		evaluation,
		board,
		strip,
		message,
		controls,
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
				{#if head}<header class="head">{@render head()}</header>{/if}
				<div class="panel">{@render panel?.()}</div>
				<div class="message" data-region="message">{@render message()}</div>
				<div class="controls" data-region="controls">{@render controls()}</div>
			</aside>
		</div>
	{:else}
		<div
			class="column"
			class:nav
			class:bars={phoneBars && (opponent || own)}
			class:with-eval={!!evaluation}
			class:with-strip={!!strip}
		>
			{#if phoneBoard}
				{#if phoneBars && opponent}
					<div class="bar" data-region="opponent">{@render opponent()}</div>
				{/if}
				{#if evaluation}<div class="evaluation">{@render evaluation()}</div>{/if}
				<div class="board-row" data-region="board">{@render board()}</div>
				{#if phoneBars && own}
					<div class="bar" data-region="own">{@render own()}</div>
				{/if}
				{#if strip}<div class="strip" data-region="strip">{@render strip()}</div>{/if}
			{/if}
			<div class="message" data-region="message">{@render message()}</div>
			<div class="controls" data-region="controls">{@render controls()}</div>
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

	.controls {
		position: relative;
		display: grid;
		min-width: 0;
	}

	/*
	 * Phone. The column fills the screen between its chrome exactly: the nav bar or the status
	 * bar above, the home indicator or the tab bar below.
	 */
	.column {
		--strip: 3rem;
		--controls: 4.25rem;
		--message-min: 5rem;
		--eval-row: calc(18px + var(--space-2));
		--above: var(--status-bar);
		--below: calc(var(--tabbar-height) + var(--safe-bottom));
		--rows: calc(
			var(--bars, 0px) + var(--eval, 0px) + var(--strip-row, 0px) + var(--controls) +
				var(--message-min)
		);
		--size: min(100cqw, var(--app-height) - var(--above) - var(--below) - var(--rows));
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

	.column.bars {
		--bars: calc(2 * var(--bar));
	}

	.column.with-eval {
		--eval: var(--eval-row);
	}

	.column.with-strip {
		--strip-row: var(--strip);
	}

	.column > * {
		flex: none;
	}

	.column .bar {
		height: var(--bar);
		padding: 0 var(--space-3);
	}

	.column .evaluation {
		height: var(--eval-row);
		padding: 0 var(--space-3) var(--space-2);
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

	.column .message {
		flex: 1 1 0;
		padding: var(--space-2) var(--space-3);
	}

	.column .controls {
		height: var(--controls);
		padding: var(--space-1) var(--space-2) var(--space-2);
	}

	/*
	 * Wider. The board between its bars, room over the top bar for what the opponent says, a
	 * gutter either side for an evaluation bar, and beside it all the card, as tall.
	 */
	.stage {
		--pad: var(--space-5);
		--say: var(--space-6);
		--side: clamp(16rem, 30cqw, 23rem);
		--gap: var(--space-3);
		--gutter: calc(var(--pad) + var(--eval-gutter));
		--column: calc(var(--size) + 2 * var(--bar) + 2 * var(--space-2));
		--size: min(
			100cqw - var(--side) - var(--gap) - 2 * var(--gutter),
			var(--app-height) - 2 * var(--pad) - var(--say) - 2 * var(--bar) - 2 * var(--space-2)
		);
		--message: var(--desk-message, 10rem);
		display: grid;
		grid-template-columns: var(--size) var(--side);
		justify-content: center;
		align-items: start;
		gap: var(--gap);
		padding: calc(var(--pad) + var(--say)) var(--gutter) var(--pad);
		min-height: var(--app-height);
	}

	/* A board in the same place on the screens either side of a change stays put through it. */
	:global(:root[data-navigation]) .board-col {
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

	.side {
		display: flex;
		flex-direction: column;
		height: var(--column);
		overflow: hidden;
	}

	.side > * {
		flex: none;
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		min-height: 3.5rem;
		padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4);
		border-bottom: 1px solid var(--border);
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
				100cqw - 2 * var(--gutter),
				var(--app-height) - 2 * var(--pad) - var(--say) - 2 * var(--bar) - 2 * var(--space-2) -
					var(--gap) - var(--side-height)
			);
			grid-template-columns: var(--size);
		}

		.side {
			height: max(
				var(--side-height),
				var(--app-height) - 2 * var(--pad) - var(--say) - var(--column) - var(--gap)
			);
		}
	}
</style>
