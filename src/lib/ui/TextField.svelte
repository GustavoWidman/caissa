<script lang="ts">
	import type { HTMLInputAttributes, HTMLTextareaAttributes } from 'svelte/elements';

	interface Props extends Omit<HTMLInputAttributes, 'value'> {
		value?: string | number | null;
		/** Makes the field a textarea this many lines tall. */
		rows?: number;
		/** Sets the text in the monospaced font, for codes and notation. */
		mono?: boolean;
		invalid?: boolean;
	}

	let {
		value = $bindable(),
		rows,
		mono = false,
		invalid = false,
		class: className,
		...rest
	}: Props = $props();

	const classes = $derived(['field', className, { mono }]);
</script>

<!-- The width is the container's, capped by --field-width. -->
{#if rows}
	<textarea
		class={classes}
		{rows}
		aria-invalid={invalid || undefined}
		bind:value
		{...rest as HTMLTextareaAttributes}></textarea>
{:else}
	<input class={classes} aria-invalid={invalid || undefined} bind:value {...rest} />
{/if}

<style>
	.field {
		flex: 1 1 8rem;
		width: 100%;
		min-width: 0;
		max-width: var(--field-width, none);
		height: 2.75rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		background: var(--sunken);
		box-shadow: var(--sunken-shadow);
		color: var(--text);
		font-size: var(--text-md);
		transition: var(--transition-control);
	}

	@media (min-width: 760px) {
		.field {
			height: 2.5rem;
		}
	}

	textarea.field {
		height: auto;
		padding-block: var(--space-2);
		line-height: var(--leading-body);
		resize: vertical;
	}

	.field::placeholder {
		color: var(--text-faint);
	}

	.field:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.field[aria-invalid='true'] {
		border-color: var(--danger);
	}

	.mono {
		font-family: var(--font-mono);
	}

	/* iOS zooms into a focused field set under 16px. */
	@media (pointer: coarse) {
		.field {
			font-size: var(--text-lg);
		}
	}
</style>
