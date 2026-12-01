<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props extends Omit<HTMLButtonAttributes, 'children'> {
		variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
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
	<a class="button {variant} {size}" class:block {href}>
		{#if icon}<Icon name={icon} size="1.25em" />{/if}
		{@render children()}
	</a>
{:else}
	<button class="button {variant} {size}" class:block type="button" {...rest}>
		{#if icon}<Icon name={icon} size="1.25em" />{/if}
		{@render children()}
	</button>
{/if}

<style>
	.button {
		--edge: 0px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.5em;
		min-height: 2.75rem;
		padding: 0 1.1em var(--edge);
		border: 0;
		border-radius: var(--radius-md);
		font-weight: 700;
		font-size: var(--text-md);
		line-height: 1.1;
		text-decoration: none;
		white-space: nowrap;
		user-select: none;
		-webkit-user-select: none;
		transition:
			background-color var(--dur-fast) var(--ease),
			box-shadow var(--dur-fast) var(--ease),
			translate var(--dur-fast) var(--ease),
			opacity var(--dur-fast);
	}

	.button:active:not(:disabled) {
		translate: 0 1px;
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
		min-height: 2.125rem;
		font-size: var(--text-sm);
		padding-inline: 0.85em;
		border-radius: var(--radius-sm);
	}

	.lg {
		min-height: 3.25rem;
		font-size: var(--text-lg);
	}

	.xl {
		min-height: 4.25rem;
		font-size: var(--text-xl);
		border-radius: var(--radius-lg);
		padding-inline: 1.5em;
	}

	.primary {
		--edge: 4px;
		background: var(--primary);
		color: var(--on-primary);
		box-shadow: inset 0 calc(-1 * var(--edge)) 0 var(--primary-edge);
		text-shadow: 0 1px 1px rgb(0 0 0 / 0.18);
	}

	.primary:hover:not(:disabled) {
		background: var(--primary-hover);
	}

	.primary:active:not(:disabled) {
		box-shadow: inset 0 calc(-1 * var(--edge) + 1px) 0 var(--primary-edge);
	}

	.danger {
		--edge: 3px;
		background: var(--danger);
		color: #fff;
		box-shadow: inset 0 calc(-1 * var(--edge)) 0 rgb(0 0 0 / 0.22);
	}

	.danger:hover:not(:disabled) {
		background: color-mix(in srgb, var(--danger) 88%, white);
	}

	.secondary {
		--edge: 3px;
		background: var(--surface-3);
		color: var(--text);
		box-shadow: inset 0 calc(-1 * var(--edge)) 0 rgb(0 0 0 / 0.16);
	}

	.secondary:hover:not(:disabled) {
		background: color-mix(in srgb, var(--surface-3) 85%, var(--text));
	}

	.ghost {
		background: transparent;
		color: var(--text-muted);
	}

	.ghost:hover:not(:disabled) {
		background: var(--surface-2);
		color: var(--text);
	}
</style>
