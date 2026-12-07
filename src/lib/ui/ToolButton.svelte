<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props extends Omit<HTMLButtonAttributes, 'children'> {
		label: string;
		icon?: IconName;
		/** A picture in place of the icon, such as a face. */
		media?: Snippet;
		/**
		 * `bar` fills a cell of a phone toolbar; `tile` sits on a card in a grid of tiles; `rail`
		 * is an item of the narrow sidebar.
		 */
		variant?: 'bar' | 'tile' | 'rail';
		/** Shows the tool as switched on. */
		on?: boolean;
		/** Shows the tool at work, such as a hint being worked out: its icon breathes. */
		busy?: boolean;
		/** Renders a link. */
		href?: string;
		/** Marks the link as the page shown. */
		current?: boolean;
	}

	let {
		label,
		icon,
		media,
		variant = 'bar',
		on = false,
		busy = false,
		href,
		current = false,
		...rest
	}: Props = $props();

	const ICON_SIZE = { bar: 26, tile: 22, rail: 24 } as const;
</script>

{#snippet content()}
	{#if media}{@render media()}{:else if icon}<Icon
			name={icon}
			size={ICON_SIZE[variant]}
			fill={on || current}
		/>{/if}
	<span class="label">{label}</span>
{/snippet}

{#if href}
	<a
		class="tool {variant}"
		class:on
		{href}
		aria-current={current ? 'page' : undefined}
		title={rest.title}
		aria-label={rest['aria-label']}
	>
		{@render content()}
	</a>
{:else}
	<button
		type="button"
		class="tool {variant}"
		class:on
		class:busy
		aria-busy={busy || undefined}
		{...rest}
	>
		{@render content()}
	</button>
{/if}

<style>
	.tool {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-half);
		min-width: 0;
		padding: var(--space-1) 0;
		border: 0;
		border-radius: var(--radius-lg);
		background: none;
		color: var(--text-muted);
		font-family: var(--font-display);
		font-size: var(--text-2xs);
		font-weight: var(--weight-bold);
		line-height: var(--leading-snug);
		text-decoration: none;
		cursor: pointer;
		transition: var(--transition-control);
	}

	.label {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bar {
		min-height: 3.25rem;
	}

	/* A press dims the tool and lays a tint behind it in the frame it lands. */
	.bar:active:not(:disabled),
	.rail:active:not(:disabled) {
		opacity: 0.8;
		background: var(--pressed);
		transition-duration: var(--dur-instant);
	}

	/* A raised key on a card, pressed by its shading. */
	.tile {
		min-height: 3.5rem;
		border-radius: var(--radius-md);
		background: var(--raised);
		box-shadow: var(--raised-shadow);
		color: var(--text);
	}

	.tile:active:not(:disabled) {
		opacity: 1;
		background: var(--raised-pressed);
		box-shadow: var(--raised-shadow-pressed);
		color: var(--text-strong);
		transition-duration: var(--dur-instant);
	}

	.rail {
		width: 4rem;
		padding: var(--space-2) 0;
		border-radius: var(--radius-md);
	}

	@media (hover: hover) {
		.tool:hover:not(:disabled, [aria-current='page']) {
			background: var(--hover);
			color: var(--text-strong);
		}

		.tile:hover:not(:disabled) {
			background: var(--raised-hover);
		}
	}

	.tool:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.tile:disabled {
		box-shadow: none;
	}

	.busy :global(.icon) {
		animation: breathe var(--dur-loop) var(--ease-in-out) infinite;
	}

	@keyframes breathe {
		50% {
			opacity: 0.4;
		}
	}

	.on {
		color: var(--primary-text);
	}

	.tool[aria-current='page'] {
		background: var(--current);
		color: var(--text-strong);
	}

	.tool[aria-current='page'] :global(.icon) {
		color: var(--primary);
	}
</style>
