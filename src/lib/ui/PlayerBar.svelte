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
		/**
		 * One slim line, as over and under a phone's board in a game: a small face, the name and
		 * the captured pieces in a row, and the clock at the end.
		 */
		slim?: boolean;
		/** Whether the face and name show. A slim row under the player's own board leaves them out. */
		named?: boolean;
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
		speech,
		slim = false,
		named = true
	}: Props = $props();

	const material = $derived(materialOf(fen));
	const captured = $derived(material.captured[color]);
	const lead = $derived(color === 'white' ? material.diff : -material.diff);
	const other = $derived(color === 'white' ? 'black' : 'white');
</script>

<div class="player" class:active class:slim>
	{#if named}<Avatar {name} {face} {icon} {mood} size={slim ? 28 : 40} />{/if}
	<div class="info">
		{#if named}
			<div class="name-line">
				<span class="name">{name}</span>
				{#if rating != null}<span class="rating tabular">({rating})</span>{/if}
				{#if status}<span class="status">{status}</span>{/if}
				{@render badge?.()}
			</div>
		{:else}
			<span class="visually-hidden">{name}</span>
		{/if}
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
		gap: var(--space-2);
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
		gap: var(--space-half);
	}

	.name-line {
		display: flex;
		align-items: baseline;
		gap: var(--space-1);
		min-width: 0;
		line-height: var(--leading-tight);
	}

	.name {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-md);
		font-weight: var(--weight-heavy);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rating {
		flex: none;
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.status {
		color: var(--text-faint);
		font-size: var(--text-sm);
		animation: breathe var(--dur-loop) var(--ease-in-out) infinite;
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
		color: var(--text-faint);
		font-family: var(--font-display);
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
	}

	.clock-slot {
		flex: none;
	}

	/* Slim: everything on one line, the captured pieces after the name. */
	.slim {
		min-height: 0;
		height: 100%;
	}

	.slim .info {
		flex-direction: row;
		justify-content: flex-start;
		align-items: center;
		gap: var(--space-2);
	}

	.slim .name-line {
		flex: 0 1 auto;
	}

	.slim .captured {
		flex: 0 1 auto;
		overflow: hidden;
	}

	.slim .taken:first-child {
		margin-left: 0;
	}

	@keyframes breathe {
		50% {
			opacity: 0.4;
		}
	}
</style>
