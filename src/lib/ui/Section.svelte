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
		padding-inline: var(--space-4);
	}

	h2 {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		line-height: var(--leading-snug);
	}
</style>
