<script lang="ts">
	import type { Snippet } from 'svelte';
	import { CAISSA_FACE } from '#lib/bots/faces.ts';
	import type { Color } from '#lib/chess/types.ts';
	import type { CoachTone } from '#lib/coach/index.ts';
	import Face from '#lib/faces/Face.svelte';
	import type { FaceSpec, Mood } from '#lib/faces/render.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import Bubble from './Bubble.svelte';
	import ClassBadge from './ClassBadge.svelte';
	import { MOVE_CLASSES } from './classes.ts';
	import Notation from './Notation.svelte';
	import Swap from './Swap.svelte';

	interface Props {
		/** Who speaks: Caissa, the coach, unless a bot speaks for itself. */
		name?: string;
		face?: FaceSpec;
		/** The speaker's mood. By default pleased for praise and neutral otherwise. */
		mood?: Mood;
		tone: CoachTone;
		headline: string;
		/** The side whose move the headline names, which colours its figurines. */
		mover?: Color;
		body?: string;
		/** Shows the class badge and colours the headline with it. */
		moveClass?: MoveClass | null;
		/** Buttons under the text, such as "Show me" or "Try again". */
		actions?: Snippet;
		/**
		 * A card with the speaker's name over the note, or a speech bubble from the speaker's face,
		 * for a phone, where the note sits over the board.
		 */
		variant?: 'card' | 'speech';
	}

	let {
		name = 'Caissa',
		face = CAISSA_FACE,
		mood,
		tone,
		headline,
		mover,
		body,
		moveClass,
		actions,
		variant = 'card'
	}: Props = $props();

	const accent = $derived(moveClass ? MOVE_CLASSES[moveClass].color : undefined);
	const shownMood = $derived(mood ?? (tone === 'praise' ? 'pleased' : 'neutral'));
</script>

<!-- A new note rises in over the last as it fades. -->
{#snippet note()}
	<Swap key={`${headline}\n${body ?? ''}`} sequenced>{@render said()}</Swap>
{/snippet}

{#snippet said()}
	<div class="note">
		<p class="headline">
			{#if variant === 'speech' && moveClass}<ClassBadge {moveClass} size={16} />{/if}
			<span><Notation text={headline} color={mover} /></span>
		</p>
		{#if body}<p class="body"><Notation text={body} /></p>{/if}
		{#if actions}<div class="actions">{@render actions()}</div>{/if}
	</div>
{/snippet}

{#if variant === 'speech'}
	<div class="coach spoken {tone}" style:--accent={accent} aria-live="polite">
		<!-- The tail points at the face beside the headline, measured from the bubble's foot. -->
		<Bubble as="div" tail="end" tailAt="calc(100% - 1.625rem)">{@render note()}</Bubble>
		<Face spec={face} mood={shownMood} size={40} />
	</div>
{:else}
	<div class="coach card {tone}" style:--accent={accent} aria-live="polite">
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
		{@render note()}
	</div>
{/if}

<style>
	/* A tone or a move class sets --accent; without one the headline takes the text colour where it sits. */
	.coach {
		animation: enter var(--dur) var(--ease);
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: var(--space-3);
		border-radius: var(--radius-lg);
		background: var(--surface-2);
	}

	/*
	 * The face stands by the headline, so a note cut short under its fade keeps it in sight,
	 * with the column under it free for the message area's Read more.
	 */
	.spoken {
		display: flex;
		align-items: flex-start;
		justify-content: flex-end;
		gap: var(--space-3);
	}

	.card .note {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	/* The bubble spans the row to the face, so its edge holds still as the note changes. */
	.spoken :global(.bubble) {
		flex: 1;
		min-width: 0;
	}

	.spoken :global(.face) {
		flex: none;
	}

	/* Set close, so a long note fits whole in a phone's message area. */
	.spoken .body {
		margin-top: var(--space-half);
		line-height: var(--leading-snug);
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
		font-weight: var(--weight-medium);
	}

	.class {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		color: color-mix(in srgb, var(--accent, var(--text)) 70%, var(--text));
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.headline {
		font-weight: var(--weight-medium);
		line-height: var(--leading-snug);
		color: color-mix(in srgb, var(--accent, var(--text)) 55%, var(--text));
	}

	.spoken .headline {
		display: flex;
		align-items: flex-start;
		gap: 6px;
		font-size: var(--text-sm);
	}

	.spoken .headline :global(.badge) {
		margin-top: 1px;
	}

	.body {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-regular);
		line-height: var(--leading-body);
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
