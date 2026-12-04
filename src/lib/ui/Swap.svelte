<!--
	@component
	Content that gives way to other content in the same box: when `key` changes, the new content
	rises in as the old fades out over it, and the old takes no input while it goes. Text that
	would read garbled drawn over other text waits, with `sequenced`, for the old to be gone.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { duration, easeIn, easeOut } from './motion.ts';

	interface Props {
		/** What the content shows. A new key swaps it. */
		key: unknown;
		/** Whether the new content waits for the old to fade out before it rises in. */
		sequenced?: boolean;
		children: Snippet;
	}

	let { key, sequenced = false, children }: Props = $props();
</script>

<div class="swap">
	{#key key}
		<div
			class="content"
			in:fly={{
				y: 4,
				delay: sequenced ? duration('fast') : 0,
				duration: duration('base'),
				easing: easeOut
			}}
			out:fade={{ duration: duration('fast'), easing: easeIn }}
			onoutrostart={(event) => (event.currentTarget.inert = true)}
		>
			{@render children()}
		</div>
	{/key}
</div>

<style>
	/* The content leaving and the content coming share the box while one gives way to the other. */
	.swap {
		display: grid;
		min-width: 0;
	}

	.content {
		grid-area: 1 / 1;
		min-width: 0;
	}
</style>
