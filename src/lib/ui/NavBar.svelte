<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import Icon from './Icon.svelte';

	interface Props {
		title: string;
		/** Where Back goes when the app opened on this screen, with no page of its own to return to. */
		parent: string;
		/** A line under the title, such as the opening on the board. */
		subtitle?: Snippet;
		/** At the trailing end, such as a button. */
		actions?: Snippet;
	}

	let { title, parent, subtitle, actions }: Props = $props();

	/** Whether the page before this one is a page of the app, so Back can return to it. */
	let returnable = false;
	afterNavigate(({ from }) => {
		returnable = from !== null;
	});

	function back() {
		if (returnable) history.back();
		else void goto(parent);
	}
</script>

<header class="navbar">
	<button type="button" class="back" aria-label="Back" onclick={back}>
		<Icon name="prev" size={26} />
	</button>
	<div class="heading">
		<h1 class="title">{title}</h1>
		{@render subtitle?.()}
	</div>
	<div class="actions">{@render actions?.()}</div>
</header>

<style>
	.navbar {
		position: fixed;
		inset: 0 0 auto 0;
		z-index: var(--z-chrome);
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		height: calc(var(--status-bar) + var(--navbar-height));
		padding: var(--status-bar) max(var(--space-1), env(safe-area-inset-right, 0px)) 0
			max(var(--space-1), env(safe-area-inset-left, 0px));
		background-color: var(--surface);
		border-bottom: 1px solid var(--border);
		view-transition-name: navbar;
	}

	.back {
		justify-self: start;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		border: 0;
		border-radius: var(--radius-md);
		background: none;
		color: var(--text);
	}

	.heading {
		display: grid;
		justify-items: center;
		min-width: 0;
		/* Clear of the back button and a trailing button of the same width. */
		max-width: calc(100vw - 2 * 2.75rem - 2 * var(--space-2));
	}

	.title {
		max-width: 100%;
		overflow: hidden;
		font-size: var(--text-lg);
		font-weight: 650;
		line-height: var(--leading-tight);
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.heading > :global(:not(.title)) {
		max-width: 100%;
	}

	.actions {
		justify-self: end;
		display: flex;
		align-items: center;
	}

	@media (min-width: 760px) {
		.navbar {
			display: none;
		}
	}
</style>
