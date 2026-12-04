<script lang="ts">
	import type { Color, Role, SquareName } from '#lib/chess/types.ts';
	import type { PieceSetId } from '#lib/store/index.ts';
	import { pieceUrl } from './themes.ts';

	interface Props {
		to: SquareName;
		color: Color;
		orientation: Color;
		pieces: PieceSetId;
		onpick: (role: Role | null) => void;
	}

	let { to, color, orientation, pieces, onpick }: Props = $props();

	const ROLES: readonly Role[] = ['queen', 'knight', 'rook', 'bishop'];

	const file = $derived('abcdefgh'.indexOf(to[0] ?? 'a'));
	const column = $derived(orientation === 'white' ? file : 7 - file);
	const fromTop = $derived(color === orientation);
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onpick(null)} />

<div class="promotion" role="presentation" onclick={() => onpick(null)}>
	<div
		class="column"
		class:from-top={fromTop}
		style:left="{column * 12.5}%"
		role="dialog"
		aria-label="Promote to"
	>
		{#each ROLES as role (role)}
			<button
				class="choice"
				aria-label={role}
				onclick={(e) => {
					e.stopPropagation();
					onpick(role);
				}}
			>
				<img src={pieceUrl(pieces, color, role)} alt="" draggable="false" />
			</button>
		{/each}
		<button class="cancel" aria-label="Cancel" onclick={() => onpick(null)}>
			<svg viewBox="0 0 24 24" aria-hidden="true">
				<path
					d="M6 6l12 12M18 6L6 18"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
				/>
			</svg>
		</button>
	</div>
</div>

<style>
	.promotion {
		position: absolute;
		inset: 0;
		z-index: var(--z-board-overlay);
		background: var(--promotion-scrim);
		animation: fade var(--dur) var(--ease);
	}

	.column {
		position: absolute;
		bottom: 0;
		width: 12.5%;
		display: flex;
		flex-direction: column-reverse;
		background: var(--promotion);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-3);
		overflow: hidden;
		animation: pop var(--dur) var(--ease);
	}

	.column.from-top {
		top: 0;
		bottom: auto;
		flex-direction: column;
	}

	.choice {
		width: 100%;
		aspect-ratio: 1;
		padding: 6%;
		border: 0;
		background: none;
		transition: background var(--dur-fast);
	}

	.choice:focus-visible {
		background: var(--promotion-hover);
	}

	@media (hover: hover) {
		.choice:hover {
			background: var(--promotion-hover);
		}
	}

	.choice img {
		width: 100%;
		height: 100%;
		display: block;
	}

	.cancel {
		height: 6cqw;
		min-height: 22px;
		border: 0;
		background: var(--promotion-hover);
		color: var(--on-promotion-cancel);
		display: grid;
		place-items: center;
	}

	.cancel svg {
		height: 60%;
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
	}

	@keyframes pop {
		from {
			opacity: 0;
			translate: 0 4px;
		}
	}
</style>
