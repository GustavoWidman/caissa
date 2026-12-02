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
	}

	let { icon, label, active = false, size = 'md', ...rest }: Props = $props();
</script>

<button
	type="button"
	class="icon-button {size}"
	class:active
	aria-label={label}
	title={label}
	{...rest}
>
	<Icon name={icon} size={size === 'sm' ? 16 : 20} />
</button>

<style>
	.icon-button {
		display: inline-grid;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		padding: 0;
		border: 0;
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--text-muted);
		transition:
			background-color var(--dur-fast) var(--ease),
			color var(--dur-fast) var(--ease),
			opacity var(--dur) var(--ease);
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
			background: var(--surface-2);
			color: var(--text);
		}
	}

	.icon-button:active:not(:disabled) {
		background: var(--surface-3);
	}

	.icon-button:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.active {
		color: var(--text);
		background: var(--surface-3);
	}

	@media (hover: hover) {
		.active:hover:not(:disabled) {
			color: var(--text);
			background: var(--surface-3);
		}
	}
</style>
