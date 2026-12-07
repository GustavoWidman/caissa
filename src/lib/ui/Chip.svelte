<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props extends Omit<HTMLButtonAttributes, 'children'> {
		tone?: 'neutral' | 'positive' | 'warning' | 'danger';
		/** Inverts the neutral chip, to stand out over a busy ground such as the board. */
		solid?: boolean;
		/** A dot before the text; `pulse` while something is under way. */
		dot?: boolean | 'pulse';
		icon?: IconName;
		children: Snippet;
	}

	let { tone = 'neutral', solid = false, dot = false, icon, children, ...rest }: Props = $props();
</script>

{#snippet content()}
	{#if dot}<span class="dot" class:pulse={dot === 'pulse'} aria-hidden="true"></span>{/if}
	{#if icon}<Icon name={icon} size={14} />{/if}
	{@render children()}
{/snippet}

{#if rest.onclick}
	<button type="button" class="chip {tone}" class:solid {...rest}>{@render content()}</button>
{:else}
	<span class="chip {tone}" class:solid role={rest.role} aria-label={rest['aria-label']}>
		{@render content()}
	</span>
{/if}

<style>
	.chip {
		--icon-stroke: 2.25;
		--chip-text: var(--text-muted);
		--chip-fill: var(--surface-3);
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-half) var(--space-2);
		border: 0;
		border-radius: var(--radius-sm);
		background: var(--chip-fill);
		color: var(--chip-text);
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		line-height: var(--leading-snug);
		white-space: nowrap;
		transition: var(--transition-control);
	}

	.positive {
		--chip-text: var(--primary-text);
		--chip-fill: var(--primary-soft);
	}

	.warning {
		--chip-text: var(--warning-text);
		--chip-fill: var(--warning-soft);
	}

	.danger {
		--chip-text: var(--danger-text);
		--chip-fill: var(--danger-soft);
	}

	.solid {
		--chip-text: var(--bg);
		--chip-fill: var(--text-strong);
	}

	button {
		min-height: 1.75rem;
		cursor: pointer;
	}

	@media (hover: hover) {
		button.neutral:not(.solid):hover {
			color: var(--text);
		}
	}

	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: currentColor;
	}

	@media (prefers-reduced-motion: no-preference) {
		.pulse {
			animation: pulse var(--dur-loop) var(--ease-in-out) infinite alternate;
		}
	}

	@keyframes pulse {
		to {
			opacity: 0.3;
		}
	}
</style>
