<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		checked: boolean;
		label: string;
		/** A second line under the label. */
		description?: string;
		disabled?: boolean;
		/** Replaces the text label, for a custom one. */
		children?: Snippet;
		onchange?: (checked: boolean) => void;
	}

	let {
		checked = $bindable(),
		label,
		description,
		disabled = false,
		children,
		onchange
	}: Props = $props();
</script>

<label class="toggle" class:disabled>
	<span class="text">
		{#if children}{@render children()}{:else}<span class="label">{label}</span>{/if}
		{#if description}<span class="description">{description}</span>{/if}
	</span>
	<input
		type="checkbox"
		role="switch"
		aria-label={children ? label : undefined}
		bind:checked
		{disabled}
		onchange={() => onchange?.(checked)}
	/>
	<span class="track" aria-hidden="true"><span class="thumb"></span></span>
</label>

<style>
	.toggle {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-4);
		min-height: 2.75rem;
		cursor: pointer;
	}

	.disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.text {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.label {
		font-weight: 600;
	}

	.description {
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	input {
		position: absolute;
		opacity: 0;
		width: 1px;
		height: 1px;
		pointer-events: none;
	}

	.track {
		flex: none;
		position: relative;
		width: 2.75rem;
		height: 1.625rem;
		border-radius: var(--radius-full);
		background: var(--surface-3);
		box-shadow: inset 0 0 0 1px var(--border-strong);
		transition: background-color var(--dur) var(--ease);
	}

	.thumb {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 1.25rem;
		height: 1.25rem;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.35);
		transition: translate var(--dur) var(--ease-spring);
	}

	input:checked + .track {
		background: var(--primary);
		box-shadow: none;
	}

	input:checked + .track .thumb {
		translate: 1.125rem 0;
	}

	input:focus-visible + .track {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
</style>
