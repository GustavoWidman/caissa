<script lang="ts">
	import type { Snippet } from 'svelte';
	import { CAISSA_FACE } from '#lib/bots/faces.ts';
	import type { CoachTone } from '#lib/coach/index.ts';
	import Face from '#lib/faces/Face.svelte';
	import type { FaceSpec, Mood } from '#lib/faces/render.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import ClassBadge from './ClassBadge.svelte';
	import { MOVE_CLASSES } from './classes.ts';

	interface Props {
		/** Who speaks: Caissa, the coach, unless a bot speaks for itself. */
		name?: string;
		face?: FaceSpec;
		/** The speaker's mood. By default pleased for praise and neutral otherwise. */
		mood?: Mood;
		tone: CoachTone;
		headline: string;
		body?: string;
		/** Shows the class badge and colours the headline with it. */
		moveClass?: MoveClass | null;
		/** Buttons under the text, such as "Show me" or "Try again". */
		actions?: Snippet;
	}

	let {
		name = 'Caissa',
		face = CAISSA_FACE,
		mood,
		tone,
		headline,
		body,
		moveClass,
		actions
	}: Props = $props();

	const accent = $derived(moveClass ? MOVE_CLASSES[moveClass].color : undefined);
	const shownMood = $derived(mood ?? (tone === 'praise' ? 'pleased' : 'neutral'));
</script>

<div class="coach {tone}" style:--accent={accent} aria-live="polite">
	<div class="who">
		<Face spec={face} mood={shownMood} size={32} />
		<span class="name">{name}</span>
		{#if moveClass}
			<span class="class">
				<ClassBadge {moveClass} size={18} />
				<span aria-hidden="true">{MOVE_CLASSES[moveClass].label}</span>
			</span>
		{/if}
	</div>
	<p class="headline">{headline}</p>
	{#if body}<p class="body">{body}</p>{/if}
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
</div>

<style>
	.coach {
		--accent: var(--text);
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: var(--space-3);
		border-radius: var(--radius-lg);
		background: var(--surface-2);
		animation: enter var(--dur) var(--ease);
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

	.who {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin-bottom: var(--space-1);
	}

	.name {
		flex: 1;
		min-width: 0;
		font-weight: 650;
	}

	.class {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		color: color-mix(in srgb, var(--accent) 70%, var(--text));
		font-size: var(--text-sm);
		font-weight: 650;
	}

	.headline {
		font-weight: 600;
		line-height: 1.35;
		color: color-mix(in srgb, var(--accent) 55%, var(--text));
	}

	.body {
		color: var(--text-muted);
		font-size: var(--text-sm);
		line-height: 1.5;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}

	@keyframes enter {
		from {
			opacity: 0;
			translate: 0 4px;
		}
	}
</style>
