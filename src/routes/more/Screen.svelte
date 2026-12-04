<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import PushedPage from '#lib/ui/PushedPage.svelte';

	interface Props {
		title: string;
		/** Where Back goes when the app opened on this screen. More, unless said otherwise. */
		parent?: string;
		/** A small board that shows what the screen's choices change. */
		preview?: Snippet;
		children: Snippet;
	}

	let { title, parent = resolve('/more'), preview, children }: Props = $props();
</script>

<!--
	A screen of settings pushed over More: its groups, and the preview beside them on a desktop,
	where the page widens by the preview's room.
-->
<PushedPage
	{title}
	{parent}
	--page-max={preview ? 'calc(var(--column) + var(--space-8) + 18rem)' : undefined}
>
	<div class="screen" class:previewed={!!preview}>
		{#if preview}<div class="preview">{@render preview()}</div>{/if}
		<div class="groups">{@render children()}</div>
	</div>
</PushedPage>

<style>
	.screen {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		width: 100%;
	}

	.groups {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		min-width: 0;
	}

	.preview {
		align-self: center;
		width: min(100%, 12rem);
	}

	@media (min-width: 960px) {
		.previewed {
			flex-direction: row-reverse;
			justify-content: flex-end;
			align-items: flex-start;
			gap: var(--space-8);
		}

		.previewed .groups {
			flex: 0 1 var(--column);
		}

		.preview {
			flex: 0 0 18rem;
			position: sticky;
			top: var(--space-6);
		}
	}
</style>
