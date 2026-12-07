<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** Without the card: rows straight on the surface around them, edge to edge. */
		flush?: boolean;
		children: Snippet;
	}

	let { flush = false, children }: Props = $props();
</script>

<div class="list" class:flush>
	{@render children()}
</div>

<style>
	/* Each row pads itself by --row-inset, so a row's hover fills the card to its edges. */
	.list {
		--row-inset: var(--space-4);
		display: flex;
		flex-direction: column;
		min-width: 0;
		border-radius: var(--radius-lg);
		background: var(--surface);
		box-shadow: var(--panel-shadow);
	}

	.flush {
		--row-inset: 0px;
		border-radius: 0;
		background: none;
		box-shadow: none;
	}

	.list > :global(*) {
		position: relative;
	}

	.list > :global(:first-child) {
		border-start-start-radius: inherit;
		border-start-end-radius: inherit;
	}

	.list > :global(:last-child) {
		border-end-start-radius: inherit;
		border-end-end-radius: inherit;
	}

	/* A row with a picture sets --divider-start to begin its divider after the picture. */
	.list > :global(* + *)::before {
		content: '';
		position: absolute;
		top: 0;
		left: var(--divider-start, var(--row-inset));
		right: var(--row-inset);
		border-top: 1px solid var(--border);
		pointer-events: none;
	}
</style>
