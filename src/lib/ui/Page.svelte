<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		/** Hides the heading visually, for pages whose content names itself. */
		hideTitle?: boolean;
		/** Beside the heading, such as a button. */
		aside?: Snippet;
		/** Lets the content use the full column instead of a reading width. */
		wide?: boolean;
		children: Snippet;
	}

	let { title, hideTitle = false, aside, wide = false, children }: Props = $props();
</script>

<svelte:head><title>{title} · caissa</title></svelte:head>

<div class="page" class:wide>
	<header class:visually-hidden={hideTitle}>
		<h1>{title}</h1>
		{#if aside}{@render aside()}{/if}
	</header>
	{@render children()}
</div>

<style>
	.page {
		width: 100%;
		max-width: calc(880px + 2 * var(--gutter));
		padding: calc(var(--space-4) + var(--status-bar)) var(--space-4) var(--space-8);
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.wide {
		max-width: calc(var(--content-max) + 2 * var(--gutter));
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		min-height: 2.5rem;
	}

	h1 {
		font-size: var(--text-xl);
	}

	@media (min-width: 760px) {
		.page {
			padding: var(--space-6) var(--gutter) var(--space-12);
			gap: var(--space-5);
		}

		h1 {
			font-size: var(--text-2xl);
		}
	}
</style>
