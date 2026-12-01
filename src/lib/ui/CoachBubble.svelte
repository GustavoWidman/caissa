<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { CoachTone } from '#lib/coach/index.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import Avatar from './Avatar.svelte';
	import ClassBadge from './ClassBadge.svelte';
	import { MOVE_CLASSES } from './classes.ts';

	interface Props {
		/** Who speaks. */
		name: string;
		hue?: number;
		tone: CoachTone;
		headline: string;
		body?: string;
		/** Shows the class badge and colours the headline with it. */
		moveClass?: MoveClass | null;
		/** Buttons under the text, such as "Show me" or "Try again". */
		actions?: Snippet;
	}

	let { name, hue, tone, headline, body, moveClass, actions }: Props = $props();

	const accent = $derived(moveClass ? MOVE_CLASSES[moveClass].color : undefined);
</script>

<div class="coach {tone}" style:--accent={accent} aria-live="polite">
	<Avatar {name} {hue} size={44} />
	<div class="bubble">
		<p class="headline">
			{#if moveClass}<ClassBadge {moveClass} size={20} />{/if}
			<span>{headline}</span>
		</p>
		{#if body}<p class="body">{body}</p>{/if}
		{#if actions}<div class="actions">{@render actions()}</div>{/if}
	</div>
</div>

<style>
	.coach {
		--accent: var(--text);
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		animation: enter var(--dur-slow) var(--ease);
	}

	.praise {
		--accent: var(--primary);
	}

	.warning {
		--accent: var(--warning);
	}

	.alarm {
		--accent: var(--danger);
	}

	.bubble {
		position: relative;
		flex: 1;
		min-width: 0;
		padding: var(--space-3) var(--space-4);
		border-radius: 4px var(--radius-lg) var(--radius-lg) var(--radius-lg);
		background: var(--surface-2);
		box-shadow:
			inset 0 0 0 1px var(--border),
			var(--shadow-1);
	}

	.bubble::before {
		content: '';
		position: absolute;
		top: 0;
		left: -7px;
		border-top: 10px solid var(--surface-2);
		border-left: 8px solid transparent;
	}

	.headline {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-weight: 750;
		color: var(--accent);
	}

	.body {
		margin-top: var(--space-1);
		color: var(--text-muted);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}

	@keyframes enter {
		from {
			opacity: 0;
			translate: 0 6px;
		}
	}
</style>
