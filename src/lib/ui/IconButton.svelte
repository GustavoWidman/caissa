<script lang="ts">
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props extends Omit<HTMLButtonAttributes, 'children'> {
		icon: IconName;
		/** The accessible name, also shown as a tooltip. */
		label: string;
		/** Shows the button as switched on. */
		active?: boolean;
		size?: 'sm' | 'md' | 'lg';
		/** Renders a link. */
		href?: string;
	}

	let { icon, label, active = false, size = 'md', href, ...rest }: Props = $props();

	const ICON_SIZE = { sm: 18, md: 22, lg: 24 } as const;
</script>

{#if href}
	<a
		class="icon-button {size}"
		class:active
		class:hit-area={size === 'sm'}
		{href}
		aria-label={label}
		title={label}
	>
		<Icon name={icon} size={ICON_SIZE[size]} fill={active} />
	</a>
{:else}
	<button
		type="button"
		class="icon-button {size}"
		class:active
		class:hit-area={size === 'sm'}
		aria-label={label}
		title={label}
		{...rest}
	>
		<Icon name={icon} size={ICON_SIZE[size]} fill={active} />
	</button>
{/if}

<style>
	.icon-button {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		padding: 0;
		border: 0;
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--text-muted);
		transition: var(--transition-control);
	}

	.sm {
		width: 2rem;
		height: 2rem;
		border-radius: var(--radius-sm);
	}

	.lg {
		width: 2.75rem;
		height: 2.75rem;
	}

	@media (pointer: coarse) {
		.md {
			width: 2.75rem;
			height: 2.75rem;
		}
	}

	@media (hover: hover) {
		.icon-button:hover:not(:disabled) {
			background: var(--hover);
			color: var(--text);
		}
	}

	/* A press dims the glyph and lays a tint behind it in the frame it lands. */
	.icon-button:active:not(:disabled) {
		opacity: 0.8;
		background: var(--pressed);
		transition-duration: var(--dur-instant);
	}

	.icon-button:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.active {
		color: var(--text-strong);
		background: var(--current);
	}

	@media (hover: hover) {
		.active:hover:not(:disabled) {
			background: var(--current);
		}
	}
</style>
