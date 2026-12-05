<!--
	@component
	The layout of every screen built round a board: a game, a review, a puzzle and the analysis
	board. Each region has one box, fixed for the screen's life, so nothing a screen says or
	offers moves the board or the controls.

	On a phone, top to bottom, under the nav bar or the status bar:
	- the row over the board, `--bar` tall on every screen: the upper player's bar (`opponent`),
	  or else the evaluation bar, or else `over`;
	- `board`: a square as wide as the screen, or as the height left allows;
	- `evaluation`, when the upper player's bar takes the row over the board: its row;
	- `own`: the lower player's bar;
	- `strip`: one row under the board, such as the moves; or, with `stripFill`, whatever height
	  the board leaves over the message area, such as the evaluation graph, which shows only where
	  that is room enough for it;
	- `message`: whatever the height left is, at least `--phone-message` (exactly that under a
	  strip that fills), holding what is said
	  (the coach, the bot, a prompt). What runs longer shows its first lines fading out, with Read more
	  under them, which opens it whole over the foot of the board, and Show less, which closes it;
	- `controls`: the toolbar, or the choice that stands in for it, `--controls` tall;
	then the home indicator, or the tab bar on a tab's screen. Without `phoneBoard`, only the
	message area and the controls.

	On a wider screen the board stands between the two bars, with room over the upper bar for
	what the opponent says and a gutter to its left for the evaluation bar. Beside it a card as
	tall as the screen allows holds Back, when the screen's nav bar offers one, and `head`, then
	`panel` filling the height left, then `message` and `controls`, each of a fixed height:
	`--desk-message` and `--desk-controls`, set by the screen. Without `message` the panel takes
	its height as well, as a review's summary does.

	On a phone the board's size comes from the height left once the tallest set of rows any screen
	has is set aside, so every board screen at the same size draws the same board in the same place.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { screenBack } from '#lib/ui/back.svelte.ts';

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
		/** A phone's row over the board, when neither a player's bar nor the evaluation takes it. */
		over?: Snippet;
		board: Snippet;
		/** A phone's row under the lower bar. */
		strip?: Snippet;
		/**
		 * Whether the strip takes the height the board leaves, rather than a row the board makes
		 * room for. The board keeps its size and the message area its least height.
		 */
		stripFill?: boolean;
		/** What is said. Every phone layout has the area; a wider one only with this. */
		message?: Snippet;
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
		over,
		board,
		strip,
		stripFill = false,
		message,
		controls,
		head,
		panel,
		...data
	}: Props = $props();

	const wide = new MediaQuery('(min-width: 760px)');

	/** The phone's message area, what it holds, and the board over it. */
	let area = $state(0);
	let said = $state(0);
	let boardHeight = $state(0);
	/** Whether what is said runs longer than the message area, which then shows More. */
	const long = $derived(said > area + 1);
	/** The room under what is said, opened, for Show less: `.room`'s height. */
	const ROOM = 36;
	/** Whether all of it shows, over the foot of the board. */
	let open = $state(false);
	/** How tall it opens: whole, or as much as three quarters of the board leaves room for. */
	const openHeight = $derived(Math.min(said + ROOM, area + 0.75 * boardHeight));

	// What is said next starts closed.
	$effect(() => {
		void said;
		open = false;
	});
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
				<div class="panel">{@render panel?.()}</div>
				{#if message}<div class="message" data-region="message">{@render message()}</div>{/if}
				<div class="controls" data-region="controls">{@render controls()}</div>
			</aside>
		</div>
	{:else}
		<div class="column" class:nav class:strip-fill={stripFill && !!strip && phoneBoard}>
			{#if phoneBoard}
				<div class="over" data-region="top">
					{#if phoneBars && opponent}
						<div class="bar" data-region="opponent">{@render opponent()}</div>
					{:else if evaluation}
						<div class="evaluation">{@render evaluation()}</div>
					{:else}
						{@render over?.()}
					{/if}
				</div>
				<div class="board-row" data-region="board" bind:clientHeight={boardHeight}>
					{@render board()}
				</div>
				{#if evaluation && phoneBars && opponent}
					<div class="evaluation under">{@render evaluation()}</div>
				{/if}
				{#if phoneBars && own}
					<div class="bar" data-region="own">{@render own()}</div>
				{/if}
				{#if strip}<div class="strip" data-region="strip">{@render strip()}</div>{/if}
			{/if}
			<div class="message" data-region="message" bind:clientHeight={area}>
				<div
					class="said"
					class:open
					class:fade-foot={long && !open}
					style:height={open ? `${openHeight}px` : '100%'}
				>
					<div class="saying" bind:clientHeight={said}>{@render message?.()}</div>
					{#if open}<div class="room"></div>{/if}
				</div>
				{#if long}
					<button
						type="button"
						class="more hit-area"
						aria-expanded={open}
						aria-label={open ? 'Show less' : 'Read more'}
						title={open ? 'Show less' : 'Read more'}
						onclick={() => (open = !open)}
					>
						<span class="turn" class:up={open}><Icon name="chevron" size={16} /></span>
					</button>
				{/if}
			</div>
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
		--message-min: var(--phone-message, 5rem);
		/* The least height of the message area that the board's size sets aside. */
		--message-floor: 5rem;
		--eval-row: calc(18px + var(--space-2));
		--above: var(--status-bar);
		--below: calc(var(--tabbar-height) + var(--safe-bottom));
		--rows: calc(2 * var(--bar) + var(--strip) + var(--controls) + var(--message-floor));
		/*
		 * Under a tab's screen the tab bar takes the room of the lower player's bar, which the one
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

	.column .bar {
		height: var(--bar);
		padding: 0 var(--space-3);
	}

	/* The row over the board, the same height whatever stands in it, so the board never moves. */
	.column .over {
		display: flex;
		flex-direction: column;
		justify-content: center;
		height: var(--bar);
	}

	.column .over > * {
		flex: none;
	}

	.column .evaluation {
		padding: 0 var(--space-3);
	}

	.column .evaluation.under {
		height: var(--eval-row);
		padding-top: var(--space-2);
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

	.column.strip-fill .strip {
		flex: 1 1 0;
		height: auto;
		min-height: 0;
		container: strip / size;
	}

	.column.strip-fill .message {
		flex: none;
		height: var(--message-min);
	}

	/* Too short to read, what fills the strip leaves it empty. */
	@container strip (max-height: 2.75rem) {
		.strip > :global(*) {
			visibility: hidden;
		}
	}

	/*
	 * What is said stands in a box of its own over the message area's foot: the area's height,
	 * or, opened, taller, over the foot of the board.
	 */
	.column .message {
		flex: 1 1 0;
		overflow: visible;
	}

	.said {
		position: absolute;
		inset: auto 0 0;
		z-index: var(--z-speech);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		background: var(--bg);
		transition: height var(--dur) var(--ease-out);
	}

	.said.open {
		overflow-y: auto;
		overscroll-behavior: contain;
		border-top: 1px solid var(--border);
		box-shadow: var(--shadow-2);
	}

	.saying {
		flex: 1 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-3) var(--space-1);
	}

	/* Opened, it ends with room for Show less under the last line. */
	.room {
		flex: none;
		height: calc(1.75rem + 2 * var(--space-1));
	}

	/*
	 * Under the speaker's face, in the column the face keeps clear of the words, so it covers
	 * neither. Drawn small, it takes a finger's size on a touch screen.
	 */
	.more {
		position: absolute;
		right: var(--space-3);
		bottom: var(--space-1);
		z-index: var(--z-speech);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.5rem;
		height: 1.75rem;
		padding: 0;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-full);
		background: var(--surface-2);
		color: var(--text);
		cursor: pointer;
	}

	.turn {
		display: flex;
		rotate: 90deg;
		transition: rotate var(--dur) var(--ease-out);
	}

	.turn.up {
		rotate: -90deg;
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
		/* The height under the room for what the opponent says, which the card fills. */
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
	}
</style>
