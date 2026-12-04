<script lang="ts">
	import type { Snippet } from 'svelte';
	import Face from '#lib/faces/Face.svelte';
	import type { FaceSpec } from '#lib/faces/render.ts';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props {
		/** What is not there yet, in a line. */
		text: string;
		/** `inline` sits in a list or a panel; `page` stands for a whole screen's content. */
		size?: 'inline' | 'page';
		icon?: IconName;
		face?: FaceSpec;
		/** What to do about it, as a button. */
		action?: Snippet;
	}

	let { text, size = 'inline', icon, face, action }: Props = $props();
</script>

<div class="empty {size}">
	{#if face}
		<Face spec={face} size={size === 'page' ? 56 : 32} />
	{:else if icon}
		<Icon name={icon} size={size === 'page' ? 32 : 20} />
	{/if}
	<div class="copy">
		<p>{text}</p>
		{#if action}{@render action()}{/if}
	</div>
</div>

<style>
	.empty {
		display: flex;
		align-items: flex-start;
		animation: fade var(--dur) var(--ease-out);
	}

	.copy {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
	}

	.inline {
		gap: var(--space-2);
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.inline .copy {
		gap: var(--space-2);
	}

	.page {
		gap: var(--space-4);
		color: var(--text-muted);
	}

	.page .copy {
		gap: var(--space-3);
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
	}
</style>
