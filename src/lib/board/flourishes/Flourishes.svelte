<script lang="ts">
	import { untrack, type Component } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fade } from 'svelte/transition';
	import type { Color, Fen, SquareName } from '#lib/chess/types.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import { flourishFor, type FlourishProps } from './index.ts';

	interface Props {
		fen: Fen;
		lastMove: readonly [SquareName, SquareName] | null;
		/** The class of the badge on the last move, or null when it has none. */
		moveClass: MoveClass | null;
		orientation: Color;
		/** How long the board slides a moved piece. */
		animationMs: number;
	}

	let { fen, lastMove, moveClass, orientation, animationMs }: Props = $props();

	interface Playing {
		readonly id: number;
		readonly component: Component<FlourishProps>;
		readonly square: SquareName;
		readonly delayMs: number;
	}

	/** A flourish cut short, by the next move or a flip, fades out over this long. */
	const CUT_MS = 150;

	let playing = $state.raw<Playing | null>(null);
	let plays = 0;
	/** Whether the flourish on its way out ran to the end, where the board's badge takes over. */
	let landed = $state(false);
	/** The badge on show, so a flourish plays when a badge first appears, not on every redraw. */
	let shown: string | null = null;
	let shownFen = untrack(() => fen);
	/** When the position last changed. The board first shows its position as it stands. */
	let movedAt = -Infinity;
	let shownOrientation = untrack(() => orientation);

	$effect(() => {
		const badge = lastMove && moveClass ? `${fen} ${lastMove.join('')} ${moveClass}` : null;
		if (fen !== shownFen) movedAt = performance.now();
		shownFen = fen;
		if (badge === shown) return;
		shown = badge;
		const component = flourishFor(moveClass, settings.current);
		// The flourish waits for whatever is left of the moved piece's slide.
		const delayMs = Math.max(0, movedAt + animationMs - performance.now());
		landed = false;
		playing =
			lastMove && component && !prefersReducedMotion.current
				? { id: ++plays, component, square: lastMove[1], delayMs }
				: null;
	});

	// A flip moves the badge, so a flourish in flight stops and the badge shows where it now is.
	$effect(() => {
		if (orientation === shownOrientation) return;
		shownOrientation = orientation;
		landed = false;
		playing = null;
	});
</script>

{#if playing}
	{@const { id, component: Flourish, square, delayMs } = playing}
	{#key id}
		<div class="flourish" aria-hidden="true" out:fade|global={{ duration: landed ? 0 : CUT_MS }}>
			<Flourish
				{square}
				{orientation}
				{delayMs}
				ondone={() => {
					if (playing?.id !== id) return;
					landed = true;
					playing = null;
				}}
			/>
		</div>
	{/key}
{/if}

<style>
	.flourish {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 15;
		width: var(---cg-width, 100%);
		height: var(---cg-height, 100%);
		pointer-events: none;
	}
</style>
