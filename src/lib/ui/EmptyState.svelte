<script lang="ts">
	import type { Snippet } from 'svelte';
	import Face from '#lib/faces/Face.svelte';
	import type { FaceSpec } from '#lib/faces/render.ts';
	import Bubble from './Bubble.svelte';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props {
		/** What is not there yet, in a line. With a face, the face says it. */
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

<div class="empty {size}" class:spoken={!!face}>
	{#if face}
		<Face spec={face} mood="pleased" size={size === 'page' ? 72 : 56} />
	{:else if icon}
		<span class="icon"><Icon name={icon} size={size === 'page' ? 32 : 24} /></span>
	{/if}
	<div class="copy">
		{#if face}
			<Bubble tail="start" tailAt="1rem">{text}</Bubble>
		{:else}
			<p>{text}</p>
		{/if}
		{#if action}{@render action()}{/if}
	</div>
</div>

<style>
	.empty {
		display: flex;
		align-items: center;
		animation: fade var(--dur) var(--ease-out);
	}

	/* A face says what is missing, in a bubble beside it. */
	.spoken {
		align-items: flex-start;
	}

	.spoken :global(.bubble) {
		font-size: var(--text-sm);
	}

	.copy {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
	}

	.icon {
		flex: none;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		border-radius: var(--radius-lg);
		background: var(--surface-3);
		color: var(--text-muted);
	}

	.inline {
		gap: var(--space-3);
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.inline .copy {
		gap: var(--space-3);
	}

	.page {
		gap: var(--space-4);
		color: var(--text-muted);
	}

	.page .copy {
		gap: var(--space-4);
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
	}
</style>
