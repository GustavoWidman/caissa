<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fade } from 'svelte/transition';
	import { duration, easeIn } from './motion.ts';

	interface Props {
		/** The side the tail points out of, towards the speaker. */
		tail?: 'start' | 'top' | 'bottom' | 'end';
		/**
		 * How far along its side the tail sits: from the left on the top and bottom, from the
		 * bottom on the start and end.
		 */
		tailAt?: string;
		/** `surface` floats over the screen; `surface-2` sits on a card. */
		fill?: 'surface' | 'surface-2';
		/** A `div` holds paragraphs of its own. */
		as?: 'p' | 'div';
		children: Snippet;
	}

	let { tail = 'bottom', tailAt, fill = 'surface', as = 'p', children }: Props = $props();
</script>

<svelte:element
	this={as}
	class="bubble {tail} {fill}"
	style:--tail-at={tailAt}
	out:fade={{ duration: duration('base'), easing: easeIn }}
>
	{@render children()}
</svelte:element>

<style>
	.bubble {
		--tail-at: 0.75rem;
		--tail-fill: var(--surface);
		position: relative;
		width: fit-content;
		max-width: 100%;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-lg);
		background: var(--tail-fill);
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		line-height: var(--leading-snug);
		animation: enter var(--dur) var(--ease-out);
	}

	.surface {
		box-shadow: var(--shadow-2);
	}

	.surface-2 {
		--tail-fill: var(--surface-2);
	}

	.bubble::after {
		content: '';
		position: absolute;
		width: 0.625rem;
		height: 0.625rem;
		border: 1px solid var(--border-strong);
		background: var(--tail-fill);
		rotate: 45deg;
	}

	.bottom {
		transform-origin: calc(var(--tail-at) + 0.375rem) 100%;
	}

	.bottom::after {
		left: var(--tail-at);
		bottom: -6px;
		border-top: 0;
		border-left: 0;
	}

	.top {
		transform-origin: calc(var(--tail-at) + 0.375rem) 0;
	}

	.top::after {
		left: var(--tail-at);
		top: -6px;
		border-right: 0;
		border-bottom: 0;
	}

	.start {
		transform-origin: 0 calc(100% - var(--tail-at) - 0.375rem);
	}

	.start::after {
		left: -6px;
		bottom: var(--tail-at);
		border-top: 0;
		border-right: 0;
	}

	.end {
		transform-origin: 100% calc(100% - var(--tail-at) - 0.375rem);
	}

	.end::after {
		right: -6px;
		bottom: var(--tail-at);
		border-bottom: 0;
		border-left: 0;
	}

	@keyframes enter {
		from {
			opacity: 0;
			scale: 0.94;
		}
	}
</style>
