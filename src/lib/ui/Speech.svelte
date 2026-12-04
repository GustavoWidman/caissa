<script lang="ts">
	import type { Snippet } from 'svelte';
	import Bubble from './Bubble.svelte';

	interface Props {
		/** What the player says. A new line shows at once and replaces the one on screen. */
		line: string | null;
		/** How long a line stays up, in milliseconds. */
		duration?: number;
		/** Whether the bubble sits above its anchor or below it, or in the flow of the page. */
		placement?: 'above' | 'below' | 'inline';
		/** Beside an inline line, the one who says it, such as their face; gone with the line. */
		speaker?: Snippet;
	}

	let { line, duration = 4000, placement = 'above', speaker }: Props = $props();

	let shown = $state<string | null>(null);

	$effect(() => {
		shown = line;
		if (!line) return;
		const timer = setTimeout(() => (shown = null), duration);
		return () => clearTimeout(timer);
	});
</script>

<!-- Always in the page, so a screen reader hears each new line once it is set. -->
<div class="speech {placement}" aria-live="polite">
	{#key shown}
		{#if shown && speaker}
			<div class="said">
				{@render speaker()}
				<Bubble tail="start" tailAt="0.875rem">{shown}</Bubble>
			</div>
		{:else if shown}
			<Bubble tail={placement === 'below' ? 'top' : 'bottom'}>{shown}</Bubble>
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

	.inline :global(.bubble) {
		margin-top: var(--space-1);
	}

	.said {
		display: flex;
		align-items: flex-end;
		gap: var(--space-3);
	}

	.said > :global(:first-child) {
		flex: none;
	}

	.below {
		top: calc(100% - 2px);
	}
</style>
