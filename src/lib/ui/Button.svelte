<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props extends Omit<HTMLButtonAttributes, 'children'> {
		/**
		 * `danger` is a secondary button with red text, for a destructive action that asks for
		 * confirmation. `danger-solid` is the red confirm button inside that confirmation.
		 */
		variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid';
		size?: 'sm' | 'md' | 'lg' | 'xl';
		/** Renders a link styled as a button. */
		href?: string;
		icon?: IconName;
		/** Fills the width of its container. */
		block?: boolean;
		children: Snippet;
	}

	let {
		variant = 'secondary',
		size = 'md',
		href,
		icon,
		block = false,
		children,
		...rest
	}: Props = $props();
</script>

{#if href}
	<a
		class="button {variant} {size}"
		class:block
		class:hit-area={size === 'sm'}
		{href}
		aria-current={rest['aria-current']}
	>
		{#if icon}<Icon name={icon} size={size === 'sm' ? 16 : 20} />{/if}
		{@render children()}
	</a>
{:else}
	<button
		class="button {variant} {size}"
		class:block
		class:hit-area={size === 'sm'}
		type="button"
		{...rest}
	>
		{#if icon}<Icon name={icon} size={size === 'sm' ? 16 : 20} />{/if}
		{@render children()}
	</button>
{/if}

<style>
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		height: 2.75rem;
		padding: 0 var(--space-4);
		border: 0;
		border-radius: var(--radius-md);
		font-weight: var(--weight-medium);
		font-size: var(--text-md);
		line-height: var(--leading-none);
		text-decoration: none;
		white-space: nowrap;
		transition: var(--transition-control);
	}

	.button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.block {
		display: flex;
		width: 100%;
	}

	.sm {
		height: 2rem;
		padding-inline: var(--space-3);
		font-size: var(--text-sm);
	}

	.lg,
	.xl {
		height: 3rem;
		font-size: var(--text-lg);
	}

	@media (min-width: 760px) {
		.md {
			height: 2.5rem;
		}
	}

	.primary {
		padding-top: 3px;
		background: var(--primary);
		border-bottom: 3px solid var(--primary-edge);
		color: var(--on-primary);
	}

	@media (hover: hover) {
		.primary:hover:not(:disabled) {
			background: var(--primary-hover);
		}
	}

	.primary:active:not(:disabled) {
		padding-top: 4px;
		border-bottom-width: 2px;
	}

	.secondary,
	.danger {
		background: var(--surface-3);
		color: var(--text);
	}

	.danger {
		color: var(--danger);
	}

	@media (hover: hover) {
		.secondary:hover:not(:disabled),
		.danger:hover:not(:disabled) {
			background: color-mix(in srgb, var(--surface-3) 88%, var(--text));
		}
	}

	.secondary:active:not(:disabled),
	.danger:active:not(:disabled) {
		background: color-mix(in srgb, var(--surface-3) 94%, var(--text));
	}

	.danger-solid {
		background: var(--danger);
		color: var(--on-primary);
	}

	@media (hover: hover) {
		.danger-solid:hover:not(:disabled) {
			background: var(--danger-hover);
		}
	}

	.ghost {
		background: transparent;
		color: var(--text-muted);
	}

	@media (hover: hover) {
		.ghost:hover:not(:disabled) {
			background: var(--surface-2);
			color: var(--text);
		}
	}

	.ghost:active:not(:disabled) {
		background: var(--surface-3);
	}
</style>
