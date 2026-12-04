<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		/** Hides the heading visually, for pages whose content names itself. */
		hideTitle?: boolean;
		/** Before the heading, such as a back button. */
		lead?: Snippet;
		/** Beside the heading, such as a button. */
		aside?: Snippet;
		/** Widens the page from the reading column, for content laid out in columns of its own. */
		wide?: boolean;
		children: Snippet;
	}

	let { title, hideTitle = false, lead, aside, wide = false, children }: Props = $props();
</script>

<svelte:head><title>{title} · caissa</title></svelte:head>

<div class="page" class:wide>
	<header class:visually-hidden={hideTitle}>
		{#if lead}{@render lead()}{/if}
		<h1>{title}</h1>
		{#if aside}{@render aside()}{/if}
	</header>
	{@render children()}
</div>

<style>
	/* Pages centre on one line beside the sidebar, and pages of one width share their edges. */
	.page {
		width: 100%;
		max-width: calc(var(--page-max, var(--column)) + 2 * var(--gutter));
		margin-inline: auto;
		padding: calc(var(--space-4) + var(--status-bar)) var(--space-4) var(--space-8);
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.wide {
		--page-max: var(--content-max);
	}

	header {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 2.5rem;
	}

	h1 {
		font-size: var(--text-xl);
		margin-right: auto;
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

	/* The page moves as one beside the sidebar while the sidebar changes width. */
	:global(:root[data-navigation='sidebar']) .page {
		view-transition-name: page;
	}
</style>
