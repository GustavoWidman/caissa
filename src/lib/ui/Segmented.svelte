<script lang="ts" generics="T extends string">
	interface Props {
		options: readonly { readonly value: T; readonly label: string }[];
		value: T;
		label: string;
		onchange?: (value: T) => void;
	}

	let { options, value = $bindable(), label, onchange }: Props = $props();

	const index = $derived(
		Math.max(
			0,
			options.findIndex((o) => o.value === value)
		)
	);
</script>

<div
	class="segmented"
	role="radiogroup"
	aria-label={label}
	style:--count={options.length}
	style:--index={index}
>
	<span class="indicator" aria-hidden="true"></span>
	{#each options as option (option.value)}
		<button
			type="button"
			role="radio"
			aria-checked={option.value === value}
			class:selected={option.value === value}
			onclick={() => {
				value = option.value;
				onchange?.(option.value);
			}}
		>
			{option.label}
		</button>
	{/each}
</div>

<style>
	.segmented {
		position: relative;
		display: grid;
		grid-template-columns: repeat(var(--count), minmax(0, 1fr));
		padding: 3px;
		border-radius: var(--radius-md);
		background: var(--surface-2);
		box-shadow: inset 0 0 0 1px var(--border);
	}

	.indicator {
		position: absolute;
		top: 3px;
		bottom: 3px;
		left: 3px;
		width: calc((100% - 6px) / var(--count));
		translate: calc(100% * var(--index)) 0;
		border-radius: calc(var(--radius-md) - 3px);
		background: light-dark(#fff, var(--surface-3));
		box-shadow: var(--shadow-1);
		transition: translate var(--dur) var(--ease);
	}

	button {
		position: relative;
		min-height: 2.25rem;
		padding: 0 0.6em;
		border: 0;
		background: none;
		color: var(--text-muted);
		font-weight: 600;
		font-size: var(--text-sm);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: color var(--dur-fast);
	}

	button:hover,
	.selected {
		color: var(--text);
	}
</style>
