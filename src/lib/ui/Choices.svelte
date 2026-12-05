<script lang="ts" generics="T extends string">
	import type { Snippet } from 'svelte';

	interface Choice {
		readonly value: T;
		readonly label: string;
		/** Spans the whole row. */
		readonly wide?: boolean;
		/** A heading shown above the first option of each run of options that share it. */
		readonly group?: string;
		/** Beside the group's heading, quieter, such as the range of ratings it covers. */
		readonly groupNote?: string;
	}

	interface Props {
		options: readonly Choice[];
		value: T;
		label: string;
		onchange?: (value: T) => void;
		/** Enter on an option picks it and runs this. */
		onactivate?: (value: T) => void;
		/** The inside of an option tile. Without it the tile shows the label. */
		option?: Snippet<[choice: Choice, checked: boolean]>;
	}

	let { options, value = $bindable(), label, onchange, onactivate, option }: Props = $props();

	let group: HTMLDivElement;

	const STEP: Readonly<Record<string, number>> = {
		ArrowRight: 1,
		ArrowDown: 1,
		ArrowLeft: -1,
		ArrowUp: -1
	};

	function pick(next: T) {
		if (next === value) return;
		value = next;
		onchange?.(next);
	}

	function keydown(event: KeyboardEvent, index: number) {
		if (event.key === 'Enter' && onactivate) {
			event.preventDefault();
			pick(options[index]!.value);
			onactivate(options[index]!.value);
			return;
		}
		const step = STEP[event.key];
		if (step === undefined) return;
		event.preventDefault();
		const next = (index + step + options.length) % options.length;
		pick(options[next]!.value);
		group.querySelectorAll<HTMLButtonElement>(':scope > button')[next]?.focus();
	}
</script>

<div class="choices" role="radiogroup" aria-label={label} bind:this={group}>
	{#each options as choice, index (choice.value)}
		{@const checked = choice.value === value}
		{#if choice.group && choice.group !== options[index - 1]?.group}
			<h3 class="group">
				{choice.group}
				{#if choice.groupNote}<span class="note tabular">{choice.groupNote}</span>{/if}
			</h3>
		{/if}
		<button
			type="button"
			role="radio"
			aria-checked={checked}
			aria-label={choice.label}
			tabindex={checked ? 0 : -1}
			class="choice"
			class:wide={choice.wide}
			onclick={() => pick(choice.value)}
			onkeydown={(event) => keydown(event, index)}
		>
			{#if option}{@render option(choice, checked)}{:else}{choice.label}{/if}
		</button>
	{/each}
</div>

<style>
	.choices {
		display: grid;
		grid-template-columns: repeat(var(--columns, 3), minmax(0, 1fr));
		gap: var(--choices-gap, var(--space-2));
	}

	.choice {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 0;
		min-height: 2.75rem;
		padding: var(--choice-padding, var(--space-2));
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		background: var(--surface);
		color: var(--text);
		font-size: var(--text-md);
		font-weight: var(--weight-medium);
		text-align: center;
		transition: var(--transition-control);
	}

	@media (hover: hover) {
		.choice:hover {
			background: var(--surface-2);
		}
	}

	/* What is picked: the look every picked tile in the app shares. */
	.choice[aria-checked='true'] {
		border-color: var(--primary);
		box-shadow: var(--ring-selected);
		background: var(--primary-soft);
	}

	.wide {
		grid-column: 1 / -1;
	}

	.group {
		grid-column: 1 / -1;
		margin-top: var(--space-3);
		font-size: var(--text-md);
		font-weight: var(--weight-bold);
		color: var(--text-muted);
	}

	.note {
		margin-left: var(--space-1);
		color: var(--text-faint);
		font-weight: var(--weight-medium);
	}
</style>
