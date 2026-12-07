<script lang="ts" generics="T extends string">
	import { untrack, type Snippet } from 'svelte';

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

	/** Where the picked option sits in the group, which the indicator covers. */
	let picked = $state<{ x: number; y: number; width: number; height: number } | null>(null);
	/** Whether the indicator slides to its next place, rather than jumping there. */
	let sliding = $state(false);

	/** Puts the indicator over the picked option, sliding there when `slide`. */
	function place(slide: boolean) {
		const option = group.querySelector<HTMLElement>(':scope > [aria-checked="true"]');
		sliding = slide && picked !== null;
		picked = option
			? {
					x: option.offsetLeft,
					y: option.offsetTop,
					width: option.offsetWidth,
					height: option.offsetHeight
				}
			: null;
	}

	// A new pick slides the indicator over; a new layout moves it with the options at once.
	$effect(() => {
		void value;
		void options;
		untrack(() => place(true));
	});

	$effect(() => {
		const observer = new ResizeObserver(() => place(false));
		observer.observe(group);
		return () => observer.disconnect();
	});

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
	{#if picked}
		<span
			class="indicator"
			class:sliding
			aria-hidden="true"
			style:translate="{picked.x}px {picked.y}px"
			style:width="{picked.width}px"
			style:height="{picked.height}px"
		></span>
	{/if}
</div>

<style>
	.choices {
		position: relative;
		display: grid;
		grid-template-columns: repeat(var(--columns, 3), minmax(0, 1fr));
		gap: var(--choices-gap, var(--space-2));
	}

	/* A raised tile. */
	.choice {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 0;
		min-height: 2.75rem;
		padding: var(--choice-padding, var(--space-2));
		border: 0;
		border-radius: var(--radius-md);
		background: var(--raised);
		box-shadow: var(--raised-shadow);
		color: var(--text);
		font-family: var(--font-display);
		font-size: var(--text-md);
		font-weight: var(--weight-bold);
		text-align: center;
		transition: var(--transition-control);
	}

	/* The press tint, over the tile's own gradient. */
	.choice::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: var(--pressed);
		opacity: 0;
		pointer-events: none;
		transition: opacity var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.choice:hover {
			background: var(--raised-hover);
		}
	}

	/*
	 * A tile in a list that scrolls shows the press once a finger has rested on it a moment, so a
	 * touch that turns into a scroll never flashes it.
	 */
	.choice:active {
		opacity: 1;
		box-shadow: var(--raised-shadow-pressed);
		transition-duration: var(--dur-instant);
		transition-delay: var(--press-delay);
	}

	.choice:active::after {
		opacity: 1;
		transition-duration: var(--dur-instant);
		transition-delay: var(--press-delay);
	}

	.choice[aria-checked='true'] {
		color: var(--text-strong);
	}

	/*
	 * What is picked: one ring and tint that slides from tile to tile, the look every picked tile
	 * in the app shares.
	 */
	.indicator {
		position: absolute;
		top: 0;
		left: 0;
		border-radius: var(--radius-md);
		background: var(--primary-soft);
		box-shadow: var(--ring-selected);
		pointer-events: none;
	}

	.sliding {
		transition:
			translate var(--dur) var(--ease-out),
			width var(--dur) var(--ease-out),
			height var(--dur) var(--ease-out);
	}

	.wide {
		grid-column: 1 / -1;
	}

	.group {
		grid-column: 1 / -1;
		margin-top: var(--space-3);
		font-family: var(--font-display);
		font-size: var(--text-md);
		font-weight: var(--weight-heavy);
		color: var(--text-strong);
	}

	.note {
		margin-left: var(--space-1);
		color: var(--text-faint);
		font-family: var(--font);
		font-weight: var(--weight-medium);
	}
</style>
