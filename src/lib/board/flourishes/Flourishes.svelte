<script lang="ts">
	import { untrack, type Component } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fade } from 'svelte/transition';
	import type { Color, Fen, SquareName } from '#lib/chess/types.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import { FlourishCue } from './cue.ts';
	import { flourishFor, type FlourishProps } from './index.ts';

	interface Props {
		fen: Fen;
		lastMove: readonly [SquareName, SquareName] | null;
		/** The class of the badge on the last move, or null when it has none. */
		moveClass: MoveClass | null;
		orientation: Color;
		/** Whether the pieces have come to rest on `fen`. A flourish starts no sooner. */
		settled: boolean;
	}

	let { fen, lastMove, moveClass, orientation, settled }: Props = $props();

	interface Playing {
		readonly id: number;
		readonly component: Component<FlourishProps>;
		readonly square: SquareName;
	}

	/** A flourish cut short, by the next move or a flip, fades out over this long. */
	const CUT_MS = 150;

	const cue = new FlourishCue(untrack(() => orientation));
	let playing = $state.raw<Playing | null>(null);
	let plays = 0;
	/** Whether the flourish on its way out ran to the end, where the board's badge takes over. */
	let landed = $state(false);
	/** Set while a flourish waits for the pieces, and keeps the board's badge back meanwhile. */
	let waiting = $state(false);

	$effect(() => {
		const flourish = flourishFor(moveClass, settings.current, prefersReducedMotion.current);
		const showing = { fen, lastMove, moveClass, orientation };
		const next = cue.next(showing, flourish !== null, settled);
		waiting = cue.waiting;
		if (!next) return;
		landed = false;
		playing =
			next.kind === 'start' && flourish
				? { id: ++plays, component: flourish.component, square: next.square }
				: null;
	});
</script>

{#if waiting}
	<div class="flourish" aria-hidden="true"></div>
{/if}
{#if playing}
	{@const { id, component: Flourish, square } = playing}
	{#key id}
		<div class="flourish" aria-hidden="true" out:fade|global={{ duration: landed ? 0 : CUT_MS }}>
			<Flourish
				{square}
				{orientation}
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
