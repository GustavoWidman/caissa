<script lang="ts">
	import { detailFor, faceMarkup, faceViewBox, type FaceSpec, type Mood } from './render.ts';

	interface Props {
		spec: FaceSpec;
		mood?: Mood;
		/** Width and height in CSS pixels. Under 32 the face is drawn with fewer details. */
		size?: number;
		/** Read by screen readers, such as the player's name. Without it the face is decorative. */
		label?: string;
	}

	let { spec, mood = 'neutral', size = 40, label }: Props = $props();

	const detail = $derived(detailFor(size));
</script>

<svg
	class="face"
	class:small={size < 32}
	class:large={size >= 64}
	width={size}
	height={size}
	viewBox={faceViewBox(spec.piece, detail)}
	style:--hue={spec.hue}
	style:--accent-hue={spec.accent}
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
	data-mood={mood}
>
	<!-- The markup is built from fixed shapes and numbers, never from text a person typed. -->
	{@html faceMarkup(spec, mood, detail)}
</svg>

<style>
	.face {
		--accent: light-dark(oklch(0.66 0.15 var(--accent-hue)), oklch(0.72 0.14 var(--accent-hue)));
		flex: none;
		display: block;
		border-radius: var(--radius-md);
		background: light-dark(oklch(0.56 0.075 var(--hue)), oklch(0.52 0.075 var(--hue)));
		user-select: none;
	}

	.small {
		border-radius: var(--radius-sm);
	}

	.large {
		border-radius: var(--radius-lg);
	}

	.face :global(.f-iv) {
		fill: var(--ivory);
	}

	.face :global(.f-ink) {
		fill: var(--ink);
	}

	.face :global(.f-ln) {
		fill: none;
		stroke: var(--ink);
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.face :global(.f-ac) {
		fill: var(--accent);
	}
</style>
