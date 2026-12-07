<script lang="ts">
	import type { Color, Score } from '#lib/chess/types.ts';
	import { expectedPoints } from '#lib/review/points.ts';
	import { fade } from 'svelte/transition';
	import { formatLead, formatScore } from './format.ts';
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
	/** White's lead as a number, signed when Black leads. */
	const label = $derived(score ? formatLead(score) : '');
	/**
	 * What the bar prints. Along a vertical bar the label stands upright, so it drops the sign: it
	 * stands at the leading side's end, over that side's colour, which says who leads.
	 */
	const shown = $derived(score && direction === 'vertical' ? formatScore(score) : label);
	const whiteLeads = $derived(share >= 0.5);
	/**
	 * The label stands at the leading side's end, over its fill, which reaches past the middle:
	 * the top of a vertical bar or the right of a horizontal one when that is where it fills from.
	 */
	const far = $derived(whiteLeads === (orientation === 'black'));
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
		{#key far}
			<span
				class="label"
				class:far
				class:white-leads={whiteLeads}
				in:fade={{ duration: duration('fast'), easing: easeOut }}
				out:fade={{ duration: duration('fast'), easing: easeIn }}
			>
				{shown}
			</span>
		{/key}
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
		width: 24px;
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

	/* The label stands at the leading side's end, in the colour that reads over that side's fill. */
	.label {
		position: absolute;
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--on-eval-black);
		font-family: var(--font);
		font-size: 12px;
		font-weight: var(--weight-medium);
		font-variant-numeric: tabular-nums;
		line-height: var(--leading-none);
		white-space: nowrap;
		-webkit-font-smoothing: antialiased;
	}

	.label.white-leads {
		color: var(--on-eval-white);
	}

	.vertical .label {
		inset: auto 0 6px;
		font-size: 11px;
	}

	.vertical .label.far {
		inset: 6px 0 auto;
	}

	.horizontal .label {
		inset: 0 auto 0 6px;
	}

	.horizontal .label.far {
		inset: 0 6px 0 auto;
	}
</style>
