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
		width: 1.5rem;
		height: 100%;
		border-radius: var(--radius-sm);
		background: #403d39;
		overflow: hidden;
		box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.15);
	}

	.white {
		position: absolute;
		inset: auto 0 0 0;
		height: 100%;
		background: #f3f1ec;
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
		inset: 0.375rem 0 auto 0;
		text-align: center;
		font-size: 0.625rem;
		font-weight: 800;
		letter-spacing: -0.02em;
		color: #f3f1ec;
	}

	.label.bottom {
		inset: auto 0 0.375rem 0;
	}

	.label.on-white {
		color: #2a2826;
	}

	@media (max-width: 759px) {
		.eval-bar {
			width: 0.875rem;
			border-radius: 3px;
		}

		.label {
			font-size: 0.5rem;
			letter-spacing: -0.06em;
		}
	}
</style>
