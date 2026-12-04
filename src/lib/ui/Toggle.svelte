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
		min-height: 3rem;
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
		line-height: 1.3;
	}

	.description {
		color: var(--text-faint);
		font-size: var(--text-sm);
		line-height: 1.3;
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
		width: 2.5rem;
		height: 1.5rem;
		border-radius: var(--radius-full);
		background: var(--track);
		transition: background-color var(--dur) var(--ease-in-out);
	}

	.thumb {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 1.125rem;
		height: 1.125rem;
		border-radius: 50%;
		background: var(--thumb);
		transition: translate var(--dur) var(--ease-in-out);
	}

	input:checked + .track {
		background: var(--primary);
	}

	input:checked + .track .thumb {
		translate: 1rem 0;
	}

	input:focus-visible + .track {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
</style>
