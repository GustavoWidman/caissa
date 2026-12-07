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
	import Notation from './Notation.svelte';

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

	/** How far the moves run on out of sight past each end of the strip, which fades by as much. */
	let hidden = $state({ start: 0, end: 0 });

	function edges() {
		const first = list.firstElementChild;
		const last = list.lastElementChild;
		if (!first || !last) return void (hidden = { start: 0, end: 0 });
		const box = scroller.getBoundingClientRect();
		hidden = {
			start: Math.max(0, box.left - first.getBoundingClientRect().left),
			end: Math.max(0, last.getBoundingClientRect().right - box.right)
		};
	}

	const current = () => scroller.querySelector<HTMLElement>(`[data-ply="${ply}"]`);

	/** Whether the move on the board shows whole, clear of the faded edges. */
	function whole(): boolean {
		const el = current();
		if (!el) return true;
		const box = scroller.getBoundingClientRect();
		const at = el.getBoundingClientRect();
		const fade = parseFloat(getComputedStyle(scroller).getPropertyValue('--edge-fade')) || 0;
		const start = Math.min(hidden.start, fade);
		const end = Math.min(hidden.end, fade);
		return at.left >= box.left + start - 1 && at.right <= box.right - end + 1;
	}

	let check: ReturnType<typeof setTimeout> | undefined;

	/** Centres the move on the board in the list, as far as the list can scroll. */
	function reveal(behavior: ScrollBehavior) {
		const el = current();
		if (!el) return void (ply === 0 && scroller.scrollTo({ left: 0, top: 0, behavior }));
		const box = scroller.getBoundingClientRect();
		const at = el.getBoundingClientRect();
		const left = at.left - box.left + scroller.scrollLeft - (box.width - at.width) / 2;
		const top = at.top - box.top + scroller.scrollTop - (box.height - at.height) / 2;
		scroller.scrollTo({ left, top, behavior });
		// A glide that a change of layout cut short, as a badge landing on the move, ends at once.
		clearTimeout(check);
		if (behavior === 'smooth') check = setTimeout(() => whole() || reveal('instant'), 600);
	}

	const glide = (): ScrollBehavior => (prefersReducedMotion.current ? 'instant' : 'smooth');

	$effect(() => reveal(glide()));

	$effect(() => {
		let first = true;
		const observer = new ResizeObserver(() => {
			edges();
			reveal(first ? 'instant' : glide());
			first = false;
		});
		observer.observe(list);
		observer.observe(scroller);
		return () => {
			observer.disconnect();
			clearTimeout(check);
		};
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
			<span class="san">
				<Notation
					text={move.san}
					color={(index + (firstColor === 'black' ? 1 : 0)) % 2 ? 'black' : 'white'}
				/>
			</span>
		</button>
	{:else}
		<span class="move empty"></span>
	{/if}
{/snippet}

<div
	class="move-list fade-sides"
	bind:this={scroller}
	onscroll={edges}
	style:--hidden-start="{hidden.start}px"
	style:--hidden-end="{hidden.end}px"
>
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
		font-weight: var(--weight-medium);
		font-size: var(--text-md);
		white-space: nowrap;
		color: var(--text);
		transition: var(--transition-control);
	}

	@media (hover: hover) {
		button.move:hover {
			background: var(--surface-3);
		}
	}

	.move.current {
		background: var(--current);
	}

	.empty {
		color: var(--text-faint);
	}

	@media (max-width: 759px) {
		/*
		 * The strip fills the row between its arrows, and fades at an end with moves past it, so a
		 * move passing out of sight never shows sliced.
		 */
		.move-list {
			flex: 1;
			min-width: 0;
			overflow-x: auto;
			overflow-y: hidden;
			scrollbar-width: none;
			container-type: inline-size;
		}

		.move-list::-webkit-scrollbar {
			display: none;
		}

		ol {
			display: flex;
			gap: var(--space-1);
			width: max-content;
			padding-block: var(--space-1);
		}

		/*
		 * Half the strip's width of room either side of the moves, so any of them, the first and
		 * the last as well, stands in the middle when it is the one on the board.
		 */
		ol::before,
		ol::after {
			content: '';
			flex: none;
			width: calc(50cqw - var(--space-1));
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
			position: relative;
			font-size: var(--text-lg);
		}

		/* A finger's target reaches the strip's full height, past the move's own box. */
		.move::after {
			content: '';
			position: absolute;
			inset: calc((100% - 2.75rem) / 2) 0;
		}

		.move.empty:empty {
			display: none;
		}
	}
</style>
