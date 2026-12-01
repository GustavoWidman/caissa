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
	/** A mate for Black reads -M3; every other number is unsigned, placed at the leader's end. */
	const label = $derived.by(() => {
		if (!score) return '';
		const text = formatScore(score);
		return score.kind === 'mate' && score.winner === 'black' && score.moves > 0 ? `-${text}` : text;
	});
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
		<span class="label" class:bottom={labelAtBottom} class:on-white={whiteAhead}>
			{label}
		</span>
	{/if}
</div>

<style>
	.eval-bar {
		position: relative;
		width: 20px;
		height: 100%;
		background: var(--eval-black);
		border-radius: var(--radius-sm);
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
		transition: scale 450ms cubic-bezier(0.25, 0.8, 0.3, 1);
	}

	.flipped .white {
		inset: 0 0 auto 0;
		transform-origin: top;
	}

	@media (prefers-reduced-motion: reduce) {
		.white {
			transition: none;
		}
	}

	.label {
		position: absolute;
		inset: 5px 0 auto 0;
		text-align: center;
		font-family: var(--font);
		font-size: 11px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		line-height: 1;
		letter-spacing: -0.03em;
		white-space: nowrap;
		color: var(--on-eval-black);
		-webkit-font-smoothing: antialiased;
	}

	.label.bottom {
		inset: auto 0 5px 0;
	}

	.label.on-white {
		color: var(--on-eval-white);
	}
</style>
