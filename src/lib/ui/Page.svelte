<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		/** Hides the heading visually, for pages whose content names itself. */
		hideTitle?: boolean;
		/** Beside the heading, such as a button. */
		aside?: Snippet;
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
		max-width: 960px;
		margin: 0 auto;
		padding: calc(var(--space-5) + var(--safe-top)) var(--space-4) var(--space-8);
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.wide {
		max-width: 1240px;
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
	}

	@media (min-width: 760px) {
		.page {
			padding: var(--space-8) var(--space-8) var(--space-12);
			gap: var(--space-6);
		}
	}
</style>
