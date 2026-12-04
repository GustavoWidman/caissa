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
		padding: 2px;
		border-radius: var(--radius-md);
		background: var(--surface-3);
	}

	.indicator {
		position: absolute;
		top: 2px;
		bottom: 2px;
		left: 2px;
		width: calc((100% - 4px) / var(--count));
		translate: calc(100% * var(--index)) 0;
		border-radius: var(--radius-sm);
		background: var(--selected);
		transition: translate var(--dur) var(--ease);
	}

	button {
		position: relative;
		min-height: 2rem;
		padding: 0 0.375rem;
		border: 0;
		background: none;
		color: var(--text-muted);
		font-weight: var(--weight-medium);
		font-size: var(--text-sm);
		line-height: var(--leading-none);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition:
			color var(--dur-fast),
			opacity var(--dur) var(--ease);
	}

	.selected {
		color: var(--text);
	}

	@media (hover: hover) {
		button:hover {
			color: var(--text);
		}
	}
</style>
