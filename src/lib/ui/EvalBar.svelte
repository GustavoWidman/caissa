<script lang="ts">
	import type { Color, Score } from '#lib/chess/types.ts';
	import { expectedPoints } from '#lib/review/points.ts';
	import { fade } from 'svelte/transition';
	import { formatScore } from './format.ts';
	import { duration, easeIn, easeOut } from './motion.ts';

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

	const share = $derived(score ? expectedPoints(score) : 0.5);
	/** White's lead as a number, signed only when Black leads, since the label stays put. */
	const label = $derived.by(() => {
		if (!score) return '';
		const text = formatScore(score);
		if (score.kind === 'mate')
			return score.moves === 0 ? text : `${score.winner === 'black' ? '−' : ''}${text}`;
		return score.cp < 0 ? `−${text}` : text;
	});
	/**
	 * The label keeps to the end of the board's own side, whoever leads, and takes the colour
	 * that reads on the fill under it there.
	 */
	const onWhite = $derived(orientation === 'white' ? share > 0.04 : share > 0.96);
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
	in:fade={{ duration: duration('base'), easing: easeOut }}
	out:fade={{ duration: duration('fast'), easing: easeIn }}
>
	<div class="white" style:--share={share}></div>
	{#if label}
		<span class="label" class:on-white={onWhite}>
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
		transition: scale var(--dur-data) var(--ease-out);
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

	.label {
		position: absolute;
		font-family: var(--font);
		font-weight: var(--weight-medium);
		font-variant-numeric: tabular-nums;
		line-height: var(--leading-none);
		white-space: nowrap;
		color: var(--on-eval-black);
		-webkit-font-smoothing: antialiased;
	}

	.label.on-white {
		color: var(--on-eval-white);
	}

	.vertical .label {
		inset: auto 0 5px 0;
		text-align: center;
		font-size: 11px;
		letter-spacing: -0.05em;
	}

	.horizontal .label {
		inset: 0 auto 0 6px;
		display: flex;
		align-items: center;
		font-size: 12px;
	}
</style>
