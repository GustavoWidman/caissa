<!--
	@component
	A player's line in a bubble of a fixed size, over its positioned parent: as wide as the parent,
	up to 20rem, and as tall as a player's bar less a margin, with room for two lines of text. Its
	tail points left, at the face beside it.
-->
<script lang="ts">
	import Bubble from './Bubble.svelte';

	interface Props {
		/** What the player says. A new line shows at once and replaces the one on screen. */
		line: string | null;
		/** How long a line stays up, in milliseconds. */
		duration?: number;
	}

	let { line, duration = 4000 }: Props = $props();

	let shown = $state<string | null>(null);

	$effect(() => {
		shown = line;
		if (!line) return;
		const timer = setTimeout(() => (shown = null), duration);
		return () => clearTimeout(timer);
	});
</script>

<!-- Always in the page, so a screen reader hears each new line once it is set. -->
<div class="speech" aria-live="polite">
	{#key shown}
		{#if shown}
			<Bubble tail="start" tailAt="calc(50% - 0.3125rem)">
				<span class="words">{shown}</span>
			</Bubble>
		{/if}
	{/key}
</div>

<style>
	.speech {
		position: absolute;
		inset: 0;
		z-index: var(--z-speech);
		pointer-events: none;
	}

	/* Centred on the row, a line replacing another in the same place as the other fades. */
	.speech > :global(.bubble) {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		width: auto;
		max-width: 20rem;
		height: calc(var(--bar, 3.25rem) - var(--space-2));
		margin-block: auto;
		padding-block: 0;
		animation-name: from-face;
	}

	.words {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	/* It grows out of its tail, towards the speaker's face. */
	@keyframes from-face {
		from {
			opacity: 0;
			scale: 0.9;
			translate: calc(-1 * var(--space-2)) 0;
		}
	}
</style>
