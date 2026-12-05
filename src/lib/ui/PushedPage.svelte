<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import IconButton from './IconButton.svelte';
	import NavBar from './NavBar.svelte';
	import Page from './Page.svelte';

	interface Props {
		title: string;
		/** Where Back goes when the app opened on this screen, with no page of its own to return to. */
		parent: string;
		/** Widens the page from the reading column, for content laid out in columns of its own. */
		wide?: boolean;
		/**
		 * Whether a desktop shows Back beside the heading. A screen the sidebar leads to straight
		 * away, as Play, goes without it there.
		 */
		back?: boolean;
		/** At the trailing end of the nav bar and beside the heading, such as a button. */
		actions?: Snippet;
		children: Snippet;
	}

	let { title, parent, wide = false, back = true, actions, children }: Props = $props();

	/** Whether the page before this one is a page of the app, so Back can return to it. */
	let returnable = false;
	afterNavigate(({ from }) => {
		returnable = from !== null;
	});

	function goBack() {
		if (returnable) history.back();
		else void goto(parent);
	}
</script>

<!-- A screen pushed over a tab: under a nav bar on a phone, a page with Back on a desktop. -->
<NavBar {title} {parent} {actions} />
<div class="pushed-page" class:wide>
	<Page {title} {wide} aside={actions}>
		{#snippet lead()}
			{#if back}
				<span class="back"><IconButton icon="prev" label="Back" onclick={goBack} /></span>
			{/if}
		{/snippet}
		{@render children()}
	</Page>
</div>

<style>
	.back {
		display: flex;
		margin-left: calc(-1 * var(--space-2));
	}

	@media (max-width: 759px) {
		.pushed-page {
			padding-top: var(--navbar-height);
		}

		.pushed-page > :global(.page > header) {
			display: none;
		}

		/* No tab bar stands under a pushed screen, so the page itself ends clear of the home indicator. */
		.pushed-page > :global(.page) {
			--page-foot: calc(var(--space-8) + var(--safe-bottom));
		}
	}
</style>
