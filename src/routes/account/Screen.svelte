<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import Button from '#lib/ui/Button.svelte';
	import NavBar from '#lib/ui/NavBar.svelte';
	import Page from '#lib/ui/Page.svelte';

	interface Props {
		title: string;
		children: Snippet;
	}

	let { title, children }: Props = $props();
</script>

<!-- A screen pushed over Settings: under a nav bar on a phone, a page of its own on a desktop. -->
<NavBar {title} parent={resolve('/settings')} />
<div class="screen">
	<Page {title}>
		{#snippet aside()}
			<Button size="sm" variant="ghost" href={resolve('/settings')}>Done</Button>
		{/snippet}
		<div class="body">{@render children()}</div>
	</Page>
</div>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		width: 100%;
	}

	/* One column, its heading included, so Done sits at the column's edge. */
	.screen :global(.page) {
		max-width: calc(30rem + 2 * var(--gutter));
	}

	@media (max-width: 759px) {
		.screen {
			padding-top: var(--navbar-height);
		}

		.screen :global(.page > header) {
			display: none;
		}

		.screen :global(.page) {
			max-width: calc(30rem + 2 * var(--space-4));
			margin-inline: auto;
		}
	}
</style>
