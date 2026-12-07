<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		/** At the end of the title's line: a link or a small button. */
		action?: Snippet;
		children: Snippet;
	}

	let { title, action, children }: Props = $props();

	const id = $props.id();
</script>

<section aria-labelledby={id}>
	<header>
		<h2 {id}>{title}</h2>
		{@render action?.()}
	</header>
	{@render children()}
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
	}

	header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
	}

	h2 {
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		line-height: var(--leading-snug);
	}
</style>
