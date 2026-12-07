<!--
	@component
	Who speaks during a game: the speaker's face, large, at the area's start, and beside it the
	latest lines in bubbles of one size, the newest lowest. The face and the bubbles stand centred in
	the area's height, and on each other. As many bubbles show as the area's height holds, up to
	two. An area shorter than a bubble, on a short screen, shrinks the bubbles and their words alike,
	down to `LEAST`, so a line that fits one bubble fits them all. A new line comes in under the
	others and pushes them up, and the oldest out, the stack sliding to keep centred; with reduced
	motion, lines cross-fade in place.

	A bubble never grows, scrolls or fades out part of what it says: every line said in a game is
	written to fit one, three lines of text at most on the narrowest phone.
-->
<script lang="ts" generics="T extends { readonly key: string }">
	import type { Snippet } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fade, fly } from 'svelte/transition';
	import Face from '#lib/faces/Face.svelte';
	import type { FaceSpec, Mood } from '#lib/faces/render.ts';
	import Bubble from './Bubble.svelte';
	import { DURATIONS, easeIn, easeOut } from './motion.ts';

	interface Props {
		/** The lines said, oldest first. Each key names one line for as long as it is up. */
		lines: readonly T[];
		/** Who said the newest line. */
		speaker: { readonly name: string; readonly face: FaceSpec; readonly mood?: Mood };
		/** One line in its bubble. */
		line: Snippet<[T]>;
	}

	let { lines, speaker, line }: Props = $props();

	/** A bubble's height and the room between two, in rem: the same as `--bubble` and `--gap`. */
	const BUBBLE = 4.25;
	const GAP = 0.375;
	/** The smallest a bubble shrinks to, in rem: the same as the area's least height. */
	const LEAST = 3.5;
	/** The largest face, in pixels, and its share of the area's width on a narrower screen. */
	const FACE = 96;
	const FACE_SHARE = 0.235;

	let height = $state(0);
	let width = $state(0);
	const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
	/** How many bubbles the area holds: one, or two where it is tall enough for both. */
	const room = $derived(height && height + GAP * rem() >= 2 * (BUBBLE + GAP) * rem() ? 2 : 1);
	const shown = $derived(lines.slice(-room));
	/** The bubbles' size against their full one, under 1 where the area is shorter than a bubble. */
	const scale = $derived(
		height ? Math.min(1, Math.max(LEAST / BUBBLE, height / (BUBBLE * rem()))) : 1
	);
	/** How far the lowest bubble stands over the area's foot, so the stack is centred in it. */
	const lift = $derived.by(() => {
		const bubble = BUBBLE * rem() * scale;
		const stack = shown.length * bubble + (shown.length - 1) * GAP * rem();
		return Math.max(0, Math.round((height - stack) / 2));
	});
	/** As large as the area's height allows, up to its share of the width, so words keep room. */
	const faceSize = $derived(
		Math.round(Math.min(FACE, height || BUBBLE * 16, (width || 400) * FACE_SHARE))
	);

	const still = $derived(prefersReducedMotion.current);
	const enter = (node: Element) =>
		still
			? fade(node, { duration: DURATIONS.base, easing: easeOut })
			: fly(node, { y: 16, duration: DURATIONS.slow, easing: easeOut });
	const exit = (node: Element) =>
		still
			? fade(node, { duration: DURATIONS.base, easing: easeIn })
			: fly(node, { y: -12, duration: DURATIONS.base, easing: easeIn });
</script>

<div
	class="speech-area"
	bind:clientHeight={height}
	bind:clientWidth={width}
	style:--face="{faceSize}px"
	style:--scale={scale}
>
	<div class="speaker" aria-hidden="true">
		{#key speaker.name}
			<span class="face" in:fade={{ duration: DURATIONS.base }}>
				<Face spec={speaker.face} mood={speaker.mood} size={faceSize} />
			</span>
		{/key}
	</div>
	<div class="lines" aria-live="polite" aria-label="{speaker.name} says" style:--lift="{lift}px">
		{#each shown as said, i (said.key)}
			<div class="slot" style:--from-foot={shown.length - 1 - i} in:enter out:exit>
				<Bubble
					as="div"
					tail={i === shown.length - 1 ? 'start' : 'none'}
					tailAt="calc(50% - 0.3125rem)"
				>
					<div class="words">{@render line(said)}</div>
				</Bubble>
			</div>
		{/each}
	</div>
</div>

<style>
	.speech-area {
		--bubble: calc(4.25rem * var(--scale));
		--gap: 0.375rem;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		height: 100%;
		min-height: 3.5rem;
	}

	.speaker {
		position: relative;
		flex: none;
		width: var(--face);
		height: var(--face);
	}

	.face {
		position: absolute;
		inset: 0;
		display: flex;
	}

	/* The bubbles, one size each, stacked from the lowest up and lifted to stand centred. */
	.lines {
		position: relative;
		flex: 1;
		min-width: 0;
		height: 100%;
	}

	.slot {
		position: absolute;
		inset: auto 0 0;
		height: var(--bubble);
		translate: 0 calc(-1 * var(--lift) - var(--from-foot) * (var(--bubble) + var(--gap)));
		transition: translate var(--dur-slow) var(--ease-out);
	}

	.slot > :global(.bubble) {
		display: flex;
		align-items: center;
		width: 100%;
		height: 100%;
		padding: calc(1.5 * var(--space-1) * var(--scale)) calc(2.5 * var(--space-1) * var(--scale));
		font-size: calc(var(--text-sm) * var(--scale));
		line-height: var(--leading-tight);
	}

	/* Every line is written to fit; should one not, the bubble keeps its size all the same. */
	.words {
		width: 100%;
		max-height: 100%;
		overflow: hidden;
	}

	@media (prefers-reduced-motion: reduce) {
		.slot {
			transition: none;
		}
	}
</style>
