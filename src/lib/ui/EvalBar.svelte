<script lang="ts">
	import type { Color, Score } from '#lib/chess/types.ts';
	import { formatScore, whiteShare } from './format.ts';

	interface Props {
		/** From White's point of view. Null shows an even bar while the engine starts. */
		score: Score | null;
		/**
		 * The board's orientation. The side at the bottom of the board fills from the bottom of a
		 * vertical bar, or from the left of a horizontal one.
		 */
		orientation: Color;
		/** Vertical beside the board, or horizontal above it. */
		direction?: 'vertical' | 'horizontal';
	}

	let { score, orientation, direction = 'vertical' }: Props = $props();

	const share = $derived(score ? whiteShare(score) : 0.5);
	const whiteAhead = $derived(score ? share >= 0.5 : true);
	/** A mate for Black reads -M3; every other number is unsigned, placed at the leader's end. */
	const label = $derived.by(() => {
		if (!score) return '';
		const text = formatScore(score);
		return score.kind === 'mate' && score.winner === 'black' && score.moves > 0 ? `-${text}` : text;
	});
	/** The start is the end the bottom side fills from: the bottom, or the left. */
	const labelAtStart = $derived(whiteAhead === (orientation === 'white'));
</script>

<div
	class="eval-bar {direction}"
	class:flipped={orientation === 'black'}
	role="meter"
	aria-label="Evaluation"
	aria-valuemin={0}
	aria-valuemax={100}
	aria-valuenow={Math.round(share * 100)}
	aria-valuetext={label}
>
	<div class="white" style:--share={share}></div>
	{#if label}
		<span class="label" class:start={labelAtStart} class:on-white={whiteAhead}>
			{label}
		</span>
	{/if}
</div>

<style>
	.eval-bar {
		position: relative;
		background: var(--eval-black);
		border-radius: var(--radius-sm);
		overflow: hidden;
		/* Keeps the white end's edge on a light page. */
		outline: 1px solid var(--border);
		outline-offset: -1px;
	}

	.vertical {
		width: 20px;
		height: 100%;
	}

	.horizontal {
		width: 100%;
		height: 18px;
	}

	.white {
		position: absolute;
		inset: 0;
		background: var(--eval-white);
		transition: scale 450ms cubic-bezier(0.25, 0.8, 0.3, 1);
	}

	.vertical .white {
		transform-origin: bottom;
		scale: 1 var(--share);
	}

	.vertical.flipped .white {
		transform-origin: top;
	}

	.horizontal .white {
		transform-origin: left;
		scale: var(--share) 1;
	}

	.horizontal.flipped .white {
		transform-origin: right;
	}

	@media (prefers-reduced-motion: reduce) {
		.white {
			transition: none;
		}
	}

	.label {
		position: absolute;
		font-family: var(--font);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		line-height: 1;
		white-space: nowrap;
		color: var(--on-eval-black);
		-webkit-font-smoothing: antialiased;
	}

	.label.on-white {
		color: var(--on-eval-white);
	}

	.vertical .label {
		inset: 5px 0 auto 0;
		text-align: center;
		font-size: 11px;
		letter-spacing: -0.03em;
	}

	.vertical .label.start {
		inset: auto 0 5px 0;
	}

	.horizontal .label {
		inset: 0 6px 0 auto;
		display: flex;
		align-items: center;
		font-size: 12px;
	}

	.horizontal .label.start {
		inset: 0 auto 0 6px;
	}
</style>
