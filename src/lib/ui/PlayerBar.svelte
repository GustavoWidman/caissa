<script lang="ts">
	import type { Snippet } from 'svelte';
	import { pieceUrl } from '#lib/board/themes.ts';
	import type { Color, Fen } from '#lib/chess/types.ts';
	import type { FaceSpec, Mood } from '#lib/faces/render.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Avatar from './Avatar.svelte';
	import type { IconName } from './icons.ts';
	import { materialOf } from './material.ts';
	import Speech from './Speech.svelte';

	interface Props {
		name: string;
		rating?: number | null;
		/** The player's face. Without it the avatar is a neutral tile with the initial. */
		face?: FaceSpec | null;
		/** Without a face, an icon on the tile rather than the initial. */
		icon?: IconName;
		mood?: Mood;
		/** The colour this player has. */
		color: Color;
		/** The position shown, for the captured pieces and the material difference. */
		fen: Fen;
		/**
		 * Whether to show the captured pieces and the material difference: not for a position set
		 * up mid-game, as a puzzle, whose captures happened before it.
		 */
		captures?: boolean;
		/** This player is to move. */
		active?: boolean;
		/** A short status beside the name, such as "Thinking". */
		status?: string;
		/** After the name and rating, such as a warning about how this player plays. */
		badge?: Snippet;
		/** Usually a Clock. */
		clock?: Snippet;
		/**
		 * What this player says, for one who speaks: a bubble over the name and rating, between
		 * the face and the clock, for a few seconds.
		 */
		speech?: string | null;
	}

	let {
		name,
		rating,
		face,
		icon,
		mood = 'neutral',
		color,
		fen,
		captures = true,
		active = false,
		status,
		badge,
		clock,
		speech
	}: Props = $props();

	const material = $derived(materialOf(fen));
	const captured = $derived(material.captured[color]);
	const lead = $derived(color === 'white' ? material.diff : -material.diff);
	const other = $derived(color === 'white' ? 'black' : 'white');
</script>

<div class="player" class:active>
	<Avatar {name} {face} {icon} {mood} size={44} />
	<div class="info">
		<div class="name-line">
			<span class="name">{name}</span>
			{#if rating != null}<span class="rating tabular">{rating}</span>{/if}
			{#if status}<span class="status">{status}</span>{/if}
			{@render badge?.()}
		</div>
		{#if captures}
			<div class="captured" aria-label="Captured pieces">
				{#each captured as role, i (i)}
					<img
						class="taken"
						class:new-group={i > 0 && captured[i - 1] !== role}
						src={pieceUrl(settings.current.pieces, other, role)}
						alt={role}
					/>
				{/each}
				{#if lead > 0}<span class="lead tabular">+{lead}</span>{/if}
			</div>
		{/if}
		{#if speech !== undefined}<Speech line={speech} />{/if}
	</div>
	{#if clock}<div class="clock-slot">{@render clock()}</div>{/if}
</div>

<style>
	.player {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 2.5rem;
		min-width: 0;
	}

	/* Positioned, for the bubble that covers it while the player speaks. */
	.info {
		position: relative;
		align-self: stretch;
		justify-content: center;
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.name-line {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		min-width: 0;
	}

	.name {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rating {
		color: var(--text-muted);
	}

	.status {
		color: var(--text-faint);
		font-size: var(--text-sm);
		animation: breathe 1.4s ease-in-out infinite;
	}

	.captured {
		display: flex;
		align-items: center;
		height: 1.125rem;
		min-width: 0;
	}

	.taken {
		width: 1.125rem;
		height: 1.125rem;
		margin-left: -0.5rem;
	}

	.taken:first-child {
		margin-left: -0.125rem;
	}

	.taken.new-group {
		margin-left: -0.125rem;
	}

	.lead {
		margin-left: var(--space-1);
		color: var(--text-muted);
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
	}

	.clock-slot {
		flex: none;
	}

	@keyframes breathe {
		50% {
			opacity: 0.4;
		}
	}
</style>
