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
		href,
		current = false,
		...rest
	}: Props = $props();

	const ICON_SIZE = { bar: 24, tile: 20, rail: 22 } as const;
</script>

{#snippet content()}
	{#if media}{@render media()}{:else if icon}<Icon name={icon} size={ICON_SIZE[variant]} />{/if}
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
	<button type="button" class="tool {variant}" class:on {...rest}>
		{@render content()}
	</button>
{/if}

<style>
	.tool {
		--icon-stroke: 2.1;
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
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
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

	.tile {
		min-height: 3.5rem;
		background: var(--surface-2);
	}

	.rail {
		width: 4rem;
		padding: var(--space-2) 0;
		border-radius: var(--radius-md);
		font-size: var(--text-2xs);
	}

	@media (hover: hover) {
		.tool:hover:not(:disabled, [aria-current='page']) {
			background: var(--hover);
			color: var(--text);
		}

		.tile:hover:not(:disabled) {
			background: var(--surface-3);
		}
	}

	.tool:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.on {
		color: var(--primary-text);
	}

	.tool[aria-current='page'] {
		background: var(--surface-3);
		color: var(--text);
	}

	.tool[aria-current='page'] :global(.icon) {
		color: var(--primary);
	}
</style>
