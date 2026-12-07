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
	/* A row of a List, set like a ListRow. */
	.toggle {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 3.25rem;
		padding: var(--space-2) var(--row-inset, 0px);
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
		gap: var(--space-half);
		min-width: 0;
	}

	.label {
		color: var(--text-strong);
		font-weight: var(--weight-medium);
		line-height: var(--leading-snug);
	}

	.description {
		color: var(--text-faint);
		font-size: var(--text-sm);
		line-height: var(--leading-snug);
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
		width: 2.875rem;
		height: 1.75rem;
		border-radius: var(--radius-full);
		background: var(--track);
		box-shadow: var(--sunken-shadow);
		transition: background-color var(--dur) var(--ease-in-out);
	}

	.thumb {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 1.375rem;
		height: 1.375rem;
		border-radius: 50%;
		background: var(--thumb);
		box-shadow: var(--shadow-1);
		transition: translate var(--dur) var(--ease-in-out);
	}

	input:checked + .track {
		background: var(--primary);
	}

	input:checked + .track .thumb {
		translate: 1.125rem 0;
	}

	input:focus-visible + .track {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
</style>
