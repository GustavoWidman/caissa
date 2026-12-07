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
	import { MOVE_CLASSES, MOVE_MARKS, type MoveMark } from './classes.ts';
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
		/**
		 * Shows a puzzle's mark of the last move and colours the headline with it, or, given a
		 * side, a square of that side's colour, for whose move it is.
		 */
		mark?: MoveMark | Color | null;
		/** Buttons under the text, such as "Show me" or "Try again". */
		actions?: Snippet;
		/**
		 * The face and the bubble from it: the face before the bubble on a card, beside a board;
		 * after it in a phone's message area, where the column under it stays free for Read more.
		 */
		variant?: 'card' | 'speech';
		/** The face's size, larger where the coach has the room to lead the screen. */
		faceSize?: number;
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
		mark,
		actions,
		variant = 'card',
		faceSize = 40
	}: Props = $props();

	const moveMark = $derived(mark === 'correct' || mark === 'incorrect' ? mark : null);
	const side = $derived(mark === 'white' || mark === 'black' ? mark : null);
	const accent = $derived(
		moveMark ? MOVE_MARKS[moveMark].color : moveClass ? MOVE_CLASSES[moveClass].color : undefined
	);
	const shownMood = $derived(mood ?? (tone === 'praise' ? 'pleased' : 'neutral'));
</script>

{#snippet said()}
	<div class="note">
		<p class="headline">
			{#if moveMark}
				<span class="lead pop"><ClassBadge mark={moveMark} size={20} /></span>
			{:else if moveClass}
				<span class="lead pop"><ClassBadge {moveClass} size={20} /></span>
			{:else if side}
				<span class="lead side {side}" role="img" aria-label="{side} to move"></span>
			{/if}
			<span><Notation text={headline} color={mover} /></span>
		</p>
		{#if body}<p class="body"><Notation text={body} /></p>{/if}
		{#if actions}<div class="actions">{@render actions()}</div>{/if}
	</div>
{/snippet}

<!-- A new note rises in over the last as it fades. -->
<div
	class="coach {variant} {tone}"
	style:--accent={accent}
	style:--face={`${faceSize}px`}
	aria-live="polite"
>
	<Face spec={face} mood={shownMood} size={faceSize} label={name} />
	<!-- The tail points at the middle of the face, measured from the bubble's foot. -->
	<Bubble
		as="div"
		tail={variant === 'card' ? 'start' : 'end'}
		tailAt="max(0.75rem, 100% - var(--face) / 2 - 0.3125rem)"
	>
		<Swap key={`${headline}\n${body ?? ''}\n${mark ?? ''}`} sequenced>{@render said()}</Swap>
	</Bubble>
</div>

<style>
	/* A tone, a move class or a mark sets --accent; without one the headline takes the ink. */
	.coach {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		animation: enter var(--dur) var(--ease);
	}

	/* The face stands by the headline; on a phone after the bubble, which the area fades. */
	.speech {
		flex-direction: row-reverse;
	}

	/* The bubble spans the row to the face, so its edge holds still as the note changes. */
	.coach :global(.bubble) {
		flex: 1;
		min-width: 0;
		padding: var(--space-3);
		font-size: var(--text-sm);
	}

	/* Set close on a phone, so a long note fits whole in its message area. */
	.speech :global(.bubble) {
		padding-block: var(--space-2);
	}

	.coach :global(.face) {
		flex: none;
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

	.note {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	/* The headline in the display face, darkened toward the ink so it reads on the white bubble. */
	.headline {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		color: color-mix(in srgb, var(--accent, var(--on-speech)) 70%, var(--on-speech));
		font-family: var(--font-display);
		font-size: var(--text-md);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-snug);
	}

	.lead {
		flex: none;
		display: flex;
		margin-top: 0;
	}

	/* A mark comes in with a short pop, as the move it judges lands. */
	.pop {
		animation: pop var(--dur-slow) var(--ease-pop) both;
	}

	/* Whose move it is: a square of that side's colour, edged so white reads on the bubble. */
	.side {
		width: 1.125rem;
		height: 1.125rem;
		margin-top: 1px;
		border-radius: var(--radius-sm);
	}

	.side.white {
		background: var(--raised-white);
		box-shadow:
			inset 0 0 0 1.5px var(--speech-edge),
			var(--raised-white-shadow);
	}

	.side.black {
		background: var(--raised-black);
		box-shadow: var(--raised-black-shadow);
	}

	.body {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		line-height: var(--leading-snug);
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

	@keyframes pop {
		from {
			opacity: 0;
			scale: 0.4;
		}
	}
</style>
