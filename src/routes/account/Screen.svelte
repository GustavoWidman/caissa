<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import PushedPage from '#lib/ui/PushedPage.svelte';

	interface Props {
		title: string;
		children: Snippet;
	}

	let { title, children }: Props = $props();
</script>

<!-- A screen pushed over Account. -->
<PushedPage {title} parent={resolve('/account')}>
	<div class="body">{@render children()}</div>
</PushedPage>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}
</style>
