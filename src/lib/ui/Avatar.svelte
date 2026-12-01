<script lang="ts">
	import { pieceUrl } from '#lib/board/themes.ts';
	import type { Role } from '#lib/chess/types.ts';

	interface Props {
		name: string;
		/** An OKLCH hue: draws a bot's tile in that hue. Without it, a neutral tile for a person. */
		hue?: number;
		/** A bot's rating, which picks the piece on its tile. Without it the tile shows the initial. */
		rating?: number;
		size?: number;
	}

	let { name, hue, rating, size = 40 }: Props = $props();

	const TIERS: readonly [below: number, role: Role][] = [
		[800, 'pawn'],
		[1400, 'knight'],
		[1800, 'bishop'],
		[2200, 'rook'],
		[2800, 'queen']
	];

	const initial = $derived(name.trim().charAt(0).toUpperCase() || '?');
	const piece = $derived.by((): Role | null => {
		if (hue === undefined || rating === undefined) return null;
		return TIERS.find(([below]) => rating < below)?.[1] ?? 'king';
	});
</script>

<span
	class="avatar"
	class:bot={hue !== undefined}
	style:--size="{size}px"
	style:--hue={hue}
	role="img"
	aria-label={name}
>
	{#if piece}
		<span
			class="piece"
			style:--mask="url({pieceUrl('cburnett', 'white', piece)})"
			aria-hidden="true"
		></span>
	{:else}
		<span aria-hidden="true">{initial}</span>
	{/if}
</span>

<style>
	.avatar {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: var(--size);
		height: var(--size);
		border-radius: var(--radius-sm);
		background: var(--surface-3);
		color: var(--text-muted);
		font-size: calc(var(--size) * 0.45);
		font-weight: 600;
		line-height: 1;
		user-select: none;
	}

	.bot {
		background: oklch(0.52 0.07 var(--hue));
		color: var(--on-primary);
	}

	/* The piece image as a mask, so its outline fills as one white silhouette. */
	.piece {
		width: 74%;
		height: 74%;
		background: var(--on-primary);
		mask: var(--mask) center / contain no-repeat;
		-webkit-mask: var(--mask) center / contain no-repeat;
	}
</style>
