<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Props {
		title: string;
		/** A second line under the title, as text or as markup of its own. */
		subtitle?: string | Snippet;
		/** A picture before the text, --row-media wide. */
		media?: Snippet;
		/** After the text: a value, a control or buttons. */
		trailing?: Snippet;
		/** Makes the whole row a link, with a chevron at its end. */
		href?: string;
		/** Makes the whole row a button. */
		onclick?: () => void;
		/** Makes the row the label of the field it holds, so a click on its title reaches the field. */
		label?: boolean;
		/** Puts the trailing content under the text, across the row. */
		stacked?: boolean;
		disabled?: boolean;
		/** Colours the title: `danger` for a destructive action, `warning` for something to see to. */
		tone?: 'danger' | 'warning';
	}

	let {
		title,
		subtitle,
		media,
		trailing,
		href,
		onclick,
		label = false,
		stacked = false,
		disabled = false,
		tone
	}: Props = $props();

	const classes = $derived([
		'row',
		tone,
		{ stacked, disabled, plain: !subtitle, 'with-media': media, pressable: href || onclick }
	]);
</script>

{#snippet content()}
	{#if media}<span class="media">{@render media()}</span>{/if}
	<span class="text">
		<span class="title">{title}</span>
		{#if typeof subtitle === 'string'}
			<span class="subtitle">{subtitle}</span>
		{:else if subtitle}
			<span class="subtitle">{@render subtitle()}</span>
		{/if}
	</span>
	{#if trailing}<span class="trailing">{@render trailing()}</span>{/if}
	{#if href}<span class="chevron"><Icon name="chevron" size={18} /></span>{/if}
{/snippet}

{#if href}
	<a class={classes} {href} aria-disabled={disabled || undefined}>{@render content()}</a>
{:else if onclick}
	<button type="button" class={classes} {onclick} {disabled}>{@render content()}</button>
{:else if label}
	<label class={classes}>{@render content()}</label>
{:else}
	<div class={classes}>{@render content()}</div>
{/if}

<style>
	.row {
		position: relative;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
		width: 100%;
		min-height: 3.25rem;
		padding: var(--space-2) var(--row-inset, 0px);
		border: 0;
		background: transparent;
		color: var(--text);
		font: inherit;
		text-align: left;
		text-decoration: none;
		transition: var(--transition-control);
	}

	a.row:focus-visible,
	button.row:focus-visible {
		outline-offset: -2px;
	}

	@media (hover: hover) {
		a.row:hover,
		button.row:hover:not(:disabled) {
			background: var(--hover);
		}
	}

	.disabled {
		opacity: 0.5;
	}

	a.disabled,
	button.disabled {
		cursor: not-allowed;
	}

	.with-media {
		--divider-start: calc(var(--row-inset, 0px) + var(--row-media) + var(--space-3));
	}

	.media {
		flex: none;
		display: flex;
		justify-content: center;
		width: var(--row-media);
	}

	/*
	 * A title alone keeps its width and the row wraps its control under it when both do not fit.
	 * With a subtitle the text takes what the control leaves and wraps beside it.
	 */
	.text {
		flex: 0 1 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-half);
	}

	.row:not(.plain) .text {
		flex: 1 1 0;
		min-width: 0;
	}

	.title {
		color: var(--text-strong);
		font-weight: var(--weight-medium);
		line-height: var(--leading-snug);
	}

	.danger .title {
		color: var(--danger-text);
	}

	.warning .title {
		color: var(--warning-text);
	}

	.subtitle {
		color: var(--text-faint);
		font-size: var(--text-sm);
		line-height: var(--leading-snug);
	}

	.trailing {
		flex: 1 1 auto;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
		min-width: 0;
	}

	.row:not(.plain) .trailing {
		flex: 0 1 auto;
		margin-left: auto;
	}

	.chevron {
		flex: none;
		display: flex;
		margin-left: auto;
		color: var(--text-faint);
	}

	.stacked {
		flex-direction: column;
		align-items: stretch;
	}

	.row.stacked .text {
		flex: none;
	}

	.row.stacked .trailing {
		display: block;
		margin-left: 0;
	}
</style>
