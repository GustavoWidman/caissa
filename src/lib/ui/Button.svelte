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

	const ICON_SIZE = { sm: 16, md: 20, lg: 20, xl: 24 } as const;
	/** A solid button draws its icon solid. */
	const solid = $derived(variant === 'primary' || variant === 'danger-solid');
</script>

{#if href}
	<a
		class="button {variant} {size}"
		class:block
		class:hit-area={size === 'sm'}
		{href}
		aria-current={rest['aria-current']}
	>
		{#if icon}<Icon name={icon} size={ICON_SIZE[size]} fill={solid} />{/if}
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
		{#if icon}<Icon name={icon} size={ICON_SIZE[size]} fill={solid} />{/if}
		{@render children()}
	</button>
{/if}

<style>
	/*
	 * A raised control: a gradient under stacked inset shadows. A press swaps the shading in the
	 * frame it lands, deepening the foot and moving the highlight there, and fades it back after.
	 */
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		height: 2.75rem;
		padding: 0 var(--space-4);
		border: 0;
		border-radius: var(--radius-md);
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
		font-size: var(--text-md);
		line-height: var(--leading-none);
		text-decoration: none;
		white-space: nowrap;
		transition: var(--transition-control);
	}

	.button:active:not(:disabled) {
		opacity: 1;
		transition-duration: var(--dur-instant);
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
		border-radius: var(--radius-sm);
		font-size: var(--text-sm);
	}

	.lg,
	.xl {
		height: 3rem;
		border-radius: var(--radius-lg);
		font-size: var(--text-lg);
	}

	.xl {
		height: 3.5rem;
		font-weight: var(--weight-heavy);
	}

	@media (min-width: 760px) {
		.md {
			height: 2.5rem;
		}
	}

	.primary {
		background: var(--raised-primary);
		box-shadow: var(--raised-primary-shadow);
		color: var(--on-primary);
		text-shadow: var(--raised-text-shadow);
	}

	@media (hover: hover) {
		.primary:hover:not(:disabled) {
			background: var(--raised-primary-hover);
			box-shadow: var(--raised-primary-shadow-hover);
		}
	}

	.primary:active:not(:disabled) {
		background: var(--raised-primary-pressed);
		box-shadow: var(--raised-primary-shadow-pressed);
	}

	.secondary,
	.danger {
		background: var(--raised);
		box-shadow: var(--raised-shadow);
		color: var(--text);
	}

	.danger {
		color: var(--danger-text);
	}

	@media (hover: hover) {
		.secondary:hover:not(:disabled),
		.danger:hover:not(:disabled) {
			background: var(--raised-hover);
		}

		.secondary:hover:not(:disabled) {
			color: var(--text-strong);
		}
	}

	.secondary:active:not(:disabled),
	.danger:active:not(:disabled) {
		background: var(--raised-pressed);
		box-shadow: var(--raised-shadow-pressed);
	}

	.secondary:active:not(:disabled) {
		color: var(--text-strong);
	}

	.danger-solid {
		background: var(--raised-danger);
		box-shadow: var(--raised-danger-shadow);
		color: var(--on-primary);
		text-shadow: var(--raised-text-shadow);
	}

	@media (hover: hover) {
		.danger-solid:hover:not(:disabled) {
			background: var(--raised-danger-hover);
		}
	}

	.danger-solid:active:not(:disabled) {
		background: var(--raised-danger-pressed);
		box-shadow: var(--raised-danger-shadow-pressed);
	}

	.ghost {
		background: transparent;
		color: var(--text-muted);
	}

	@media (hover: hover) {
		.ghost:hover:not(:disabled) {
			background: var(--hover);
			color: var(--text);
		}
	}

	.ghost:active:not(:disabled) {
		background: var(--pressed);
		color: var(--text);
	}
</style>
