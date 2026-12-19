<script lang="ts" generics="T extends string">
	interface Props {
		options: readonly { readonly value: T; readonly label: string }[];
		value: T;
		label: string;
		disabled?: boolean;
		onchange?: (value: T) => void;
	}

	let { options, value = $bindable(), label, disabled = false, onchange }: Props = $props();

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
			class="hit-area"
			class:selected={option.value === value}
			{disabled}
			onclick={() => {
				value = option.value;
				onchange?.(option.value);
			}}
		>
			<span class="text">{option.label}</span>
		</button>
	{/each}
</div>

<style>
	/* A sunken well with a raised key in it, which slides to the picked option. */
	.segmented {
		position: relative;
		display: grid;
		grid-template-columns: repeat(var(--count), minmax(0, 1fr));
		padding: 3px;
		border-radius: var(--radius-md);
		background: var(--sunken);
		box-shadow: var(--sunken-shadow);
	}

	.indicator {
		position: absolute;
		top: 3px;
		bottom: 3px;
		left: 3px;
		width: calc((100% - 6px) / var(--count));
		translate: calc(100% * var(--index)) 0;
		border-radius: var(--radius-sm);
		background: var(--raised);
		background-color: var(--surface-3);
		box-shadow: var(--raised-shadow);
		transition: translate var(--dur) var(--ease-out);
	}

	button {
		position: relative;
		min-height: 2rem;
		padding: 0 0.375rem;
		border: 0;
		background: none;
		color: var(--text-muted);
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
		font-size: var(--text-sm);
		line-height: var(--leading-none);
		transition: var(--transition-control);
	}

	/* The label, cut short in its segment while the hit area reaches past it. */
	.text {
		display: block;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.selected {
		color: var(--text-strong);
	}

	@media (hover: hover) {
		button:hover {
			color: var(--text-strong);
		}
	}
</style>
