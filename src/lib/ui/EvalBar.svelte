<script lang="ts">
	import type { Color, Score } from '#lib/chess/types.ts';
	import { formatScore, whiteShare } from './format.ts';

	interface Props {
		/** From White's point of view. Null shows an even bar while the engine starts. */
		score: Score | null;
		/** The board's orientation: the side at the bottom fills from the bottom. */
		orientation: Color;
	}

	let { score, orientation }: Props = $props();

	const share = $derived(score ? whiteShare(score) : 0.5);
	const whiteAhead = $derived(score ? share >= 0.5 : true);
	const label = $derived(score ? formatScore(score) : '');
	/** The number sits at the leading side's end of the bar. */
	const labelAtBottom = $derived(whiteAhead === (orientation === 'white'));
</script>

<div
	class="eval-bar"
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
		<span class="label tabular" class:bottom={labelAtBottom} class:on-white={whiteAhead}>
			{label}
		</span>
	{/if}
</div>

<style>
	.eval-bar {
		position: relative;
		width: 18px;
		height: 100%;
		background: var(--eval-black);
		overflow: hidden;
		/* Keeps the white end's edge on a light page. */
		outline: 1px solid var(--border);
		outline-offset: -1px;
	}

	.white {
		position: absolute;
		inset: auto 0 0 0;
		height: 100%;
		background: var(--eval-white);
		transform-origin: bottom;
		scale: 1 var(--share);
		transition: scale 600ms var(--ease);
	}

	.flipped .white {
		inset: 0 0 auto 0;
		transform-origin: top;
	}

	.label {
		position: absolute;
		inset: 4px 0 auto 0;
		text-align: center;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: -0.04em;
		color: var(--on-eval-black);
	}

	.label.bottom {
		inset: auto 0 4px 0;
	}

	.label.on-white {
		color: var(--on-eval-white);
	}
</style>
