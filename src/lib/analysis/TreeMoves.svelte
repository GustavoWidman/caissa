<script lang="ts">
	import { turnOf } from '#lib/chess/position.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import ClassBadge from '#lib/ui/ClassBadge.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Notation from '#lib/ui/Notation.svelte';
	import { other } from './format.ts';
	import {
		writeTree,
		type MoveTree,
		type NodeId,
		type TreeNode,
		type WrittenMove
	} from './tree.ts';

	interface Props {
		tree: MoveTree;
		selected: NodeId;
		/** The badge for a move, when it has one. */
		classOf?: (node: TreeNode) => MoveClass | null;
		onselect: (id: NodeId) => void;
	}

	let { tree, selected, classOf, onselect }: Props = $props();

	const written = $derived(writeTree(tree));
	let scroller: HTMLElement;

	$effect(() => {
		void written;
		const current = scroller.querySelector<HTMLElement>(`[data-node="${CSS.escape(selected)}"]`);
		if (!current) return;
		// Scrolls the list alone: scrollIntoView would scroll the page as well.
		const box = scroller.getBoundingClientRect();
		const el = current.getBoundingClientRect();
		if (el.top < box.top || el.bottom > box.bottom)
			scroller.scrollTop += el.top - box.top - (box.height - el.height) / 2;
	});
</script>

{#snippet line(moves: readonly WrittenMove[])}
	{#each moves as move (move.node.id)}
		{@const moveClass = classOf?.(move.node) ?? null}
		{#if move.number}<span class="number tabular">{move.number}</span>{/if}
		<button
			type="button"
			class="move"
			class:current={move.node.id === selected}
			data-node={move.node.id}
			onclick={() => onselect(move.node.id)}
		>
			{#if moveClass}<ClassBadge {moveClass} size={14} />{/if}
			{#if move.node.move}<span>
					<Notation text={move.node.move.san} color={other(turnOf(move.node.fen))} />
				</span>{/if}
		</button>{#each move.variations as variation (variation[0]!.node.id)}<span class="variation">
				{@render line(variation)}
			</span>{/each}
	{/each}
{/snippet}

<div class="tree" bind:this={scroller} aria-label="Moves">
	{#if written.length === 0}
		<EmptyState text="Play a move on the board." />
	{:else}
		<p class="mainline">{@render line(written)}</p>
	{/if}
</div>

<style>
	.tree {
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
		padding: var(--space-2);
	}

	.mainline {
		line-height: 1.9;
		font-size: var(--text-sm);
	}

	.number {
		margin: 0 0.15rem 0 0.35rem;
		color: var(--text-faint);
		font-weight: var(--weight-medium);
	}

	.move {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		padding: 0 0.3rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text);
		font-weight: var(--weight-medium);
		line-height: 1.6;
		white-space: nowrap;
		transition: var(--transition-control);
	}

	@media (hover: hover) {
		.move:hover {
			background: var(--surface-3);
		}
	}

	.move.current {
		background: var(--current);
	}

	.variation {
		margin-inline: 0.2rem;
		color: var(--text-muted);
	}

	.variation::before {
		content: '(';
		color: var(--text-faint);
	}

	.variation::after {
		content: ')';
		margin-left: -0.15rem;
		color: var(--text-faint);
	}

	.variation > .number:first-child {
		margin-left: 0.1rem;
	}

	.variation .move {
		color: var(--text-muted);
		font-weight: var(--weight-regular);
	}

	.variation .move.current {
		color: var(--text);
	}
</style>
