<script lang="ts">
	import { prefersReducedMotion } from 'svelte/motion';
	import { fade, scale } from 'svelte/transition';

	interface Props {
		/** What the player says. A new line shows at once and replaces the one on screen. */
		line: string | null;
		/** How long a line stays up, in milliseconds. */
		duration?: number;
		/** Whether the bubble sits above its anchor or below it, or in the flow of the page. */
		placement?: 'above' | 'below' | 'inline';
	}

	let { line, duration = 4000, placement = 'above' }: Props = $props();

	let shown = $state<string | null>(null);

	$effect(() => {
		shown = line;
		if (!line) return;
		const timer = setTimeout(() => (shown = null), duration);
		return () => clearTimeout(timer);
	});

	const still = $derived(prefersReducedMotion.current);
</script>

<!-- Always in the page, so a screen reader hears each new line once it is set. -->
<div class="speech {placement}" aria-live="polite">
	{#key shown}
		{#if shown}
			<p
				class="bubble"
				in:scale={{ start: 0.94, duration: still ? 0 : 180 }}
				out:fade={{ duration: still ? 0 : 300 }}
			>
				{shown}
			</p>
		{/if}
	{/key}
</div>

<style>
	.speech {
		position: absolute;
		left: 0;
		z-index: var(--z-speech);
		max-width: min(24rem, 100%);
		pointer-events: none;
	}

	.above {
		bottom: calc(100% - 2px);
	}

	/* In the flow, over the speaker's face: the room it takes goes once the line fades. */
	.inline {
		position: static;
		max-width: 100%;
	}

	.inline .bubble {
		margin-top: var(--space-1);
	}

	.below {
		top: calc(100% - 2px);
	}

	.bubble {
		position: relative;
		width: max-content;
		max-width: 100%;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-lg);
		background: var(--surface);
		box-shadow: var(--shadow-2);
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		line-height: var(--leading-snug);
		transform-origin: 1.125rem 100%;
	}

	.below .bubble {
		transform-origin: 1.125rem 0;
	}

	/* The tail points at the speaker's face. */
	.bubble::after {
		content: '';
		position: absolute;
		left: 0.75rem;
		width: 0.625rem;
		height: 0.625rem;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		rotate: 45deg;
	}

	.above .bubble::after,
	.inline .bubble::after {
		bottom: -6px;
		border-top: 0;
		border-left: 0;
	}

	.below .bubble::after {
		top: -6px;
		border-right: 0;
		border-bottom: 0;
	}
</style>
