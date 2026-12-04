<script lang="ts">
	import Board from '#lib/board/Board.svelte';
	import { marksToShapes } from '#lib/board/overlays.ts';
	import { findMarks, type OverlayKind } from '#lib/chess/overlays.ts';
	import type { Fen } from '#lib/chess/types.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';

	interface Props {
		/** Draws what the assists for new games show on a board. */
		assists?: boolean;
	}

	let { assists = false }: Props = $props();

	const SAMPLE = 'r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P3/1PNP1N2/b1P2PPP/R2Q1RK1 b - - 0 10' as Fen;
	const OVERLAY_KINDS: readonly OverlayKind[] = ['undefended', 'pinned', 'checkable', 'trapped'];

	const on = $derived(settings.current.assists);
	const shapes = $derived(
		assists
			? [
					...marksToShapes(findMarks(SAMPLE, new Set(OVERLAY_KINDS.filter((kind) => on[kind])))),
					...(on.annotations ? [annotationShape('b3', 'great')] : [])
				]
			: []
	);
	const evalBar = $derived(assists && on.evalBar);
</script>

<div class="preview" class:with-eval={evalBar} aria-hidden="true">
	{#if evalBar}<EvalBar score={{ kind: 'cp', cp: 260 }} orientation="white" />{/if}
	<Board fen={SAMPLE} orientation="white" movable={null} lastMove={['b2', 'b3']} {shapes} />
</div>

<style>
	.preview {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		pointer-events: none;
	}

	.with-eval {
		grid-template-columns: auto minmax(0, 1fr);
	}
</style>
