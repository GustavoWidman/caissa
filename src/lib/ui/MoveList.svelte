<script lang="ts" module>
	import type { MoveClass } from '#lib/review/index.ts';

	export interface MoveListItem {
		readonly san: string;
		readonly class?: MoveClass | null;
	}
</script>

<script lang="ts">
	import { prefersReducedMotion } from 'svelte/motion';
	import type { Color } from '#lib/chess/types.ts';
	import ClassBadge from './ClassBadge.svelte';

	interface Props {
		moves: readonly MoveListItem[];
		/** The ply on the board: 0 is the start, n is after `moves[n - 1]`. */
		ply: number;
		onjump?: (ply: number) => void;
		/** The side that made the first move, for games set up from a position. */
		firstColor?: Color;
		firstMoveNumber?: number;
	}

	let { moves, ply, onjump, firstColor = 'white', firstMoveNumber = 1 }: Props = $props();

	const rows = $derived.by(() => {
		const out: { number: number; plies: [number, number] }[] = [];
		const offset = firstColor === 'black' ? 1 : 0;
		for (let i = 0; i < moves.length + offset; i += 2)
			out.push({ number: firstMoveNumber + i / 2, plies: [i - offset, i + 1 - offset] });
		return out;
	});

	let scroller: HTMLElement;
	let list: HTMLOListElement;

	/** Centres the move on the board in the list, as far as the list can scroll. */
	function reveal(behavior: ScrollBehavior) {
		const current = scroller.querySelector<HTMLElement>(`[data-ply="${ply}"]`);
		if (!current) return void (ply === 0 && scroller.scrollTo({ left: 0, top: 0, behavior }));
		const box = scroller.getBoundingClientRect();
		const el = current.getBoundingClientRect();
		const left = el.left - box.left + scroller.scrollLeft - (box.width - el.width) / 2;
		const top = el.top - box.top + scroller.scrollTop - (box.height - el.height) / 2;
		scroller.scrollTo({ left, top, behavior });
	}

	const glide = (): ScrollBehavior => (prefersReducedMotion.current ? 'instant' : 'smooth');

	$effect(() => reveal(glide()));

	$effect(() => {
		let first = true;
		const observer = new ResizeObserver(() => {
			reveal(first ? 'instant' : glide());
			first = false;
		});
		observer.observe(list);
		return () => observer.disconnect();
	});
</script>

{#snippet cell(index: number)}
	{@const move = moves[index]}
	{#if index < 0}
		<span class="move empty">…</span>
	{:else if move}
		<button
			type="button"
			class="move"
			class:current={index + 1 === ply}
			data-ply={index + 1}
			onclick={() => onjump?.(index + 1)}
		>
			{#if move.class}<ClassBadge moveClass={move.class} size={18} />{/if}
			<span class="san">{move.san}</span>
		</button>
	{:else}
		<span class="move empty"></span>
	{/if}
{/snippet}

<div class="move-list" bind:this={scroller}>
	{#if moves.length === 0}
		<p class="placeholder">No moves yet</p>
	{/if}
	<ol bind:this={list}>
		{#each rows as row (row.number)}
			<li class:odd={row.number % 2 === 1}>
				<span class="number tabular">{row.number}.</span>
				{@render cell(row.plies[0])}
				{@render cell(row.plies[1])}
			</li>
		{/each}
	</ol>
</div>

<style>
	.move-list {
		position: relative;
		overflow: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}

	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: grid;
		grid-template-columns: 3rem 1fr 1fr;
		align-items: center;
		min-height: 2rem;
		padding-inline: var(--space-2);
	}

	li.odd {
		background: var(--surface-2);
	}

	.number {
		color: var(--text-faint);
		font-size: var(--text-sm);
		padding-left: var(--space-2);
	}

	.move {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		justify-self: start;
		min-height: 1.625rem;
		padding: 0 0.4rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		font-weight: 600;
		font-size: var(--text-md);
		white-space: nowrap;
		color: var(--text);
		transition:
			background-color var(--dur-fast) var(--ease),
			opacity var(--dur) var(--ease);
	}

	@media (hover: hover) {
		button.move:hover {
			background: var(--surface-3);
		}
	}

	.move.current {
		background: color-mix(in srgb, var(--text) 14%, transparent);
	}

	.empty {
		color: var(--text-faint);
	}

	.placeholder {
		padding: var(--space-4);
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	@media (max-width: 759px) {
		.move-list {
			overflow-x: auto;
			overflow-y: hidden;
			scrollbar-width: none;
		}

		.move-list::-webkit-scrollbar {
			display: none;
		}

		/* Centred while the moves fit, from the start once they scroll. */
		ol {
			display: flex;
			gap: var(--space-1);
			width: max-content;
			margin-inline: auto;
			padding: var(--space-1) var(--space-2);
		}

		li,
		li.odd {
			display: flex;
			gap: 0.125rem;
			min-height: 2.25rem;
			padding: 0;
			background: none;
		}

		.number {
			align-self: center;
			padding-left: var(--space-1);
		}

		.move {
			font-size: var(--text-lg);
		}

		.move.current {
			box-shadow: inset 0 -2px 0 var(--text-muted);
		}

		.move.empty:empty {
			display: none;
		}

		.placeholder {
			padding: var(--space-2) var(--space-4);
		}
	}
</style>
