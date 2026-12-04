<script lang="ts">
	import { onMount } from 'svelte';
	import { loadOpeningBook, openingAlong, type OpeningBook } from '#lib/chess/openings.ts';
	import { START_FEN, epdOf } from '#lib/chess/position.ts';
	import type { Fen } from '#lib/chess/types.ts';

	interface Props {
		/** The line on the board: the first position through the one shown. */
		fens: readonly Fen[];
		/** Small and centred, under a screen's title, and quiet until an opening is known. */
		subtitle?: boolean;
	}

	let { fens, subtitle = false }: Props = $props();

	let book = $state.raw<OpeningBook | null>(null);
	onMount(() => void loadOpeningBook().then((b) => (book = b)));

	const opening = $derived(book ? openingAlong(book, fens) : undefined);
	const fromStart = $derived(!!fens[0] && epdOf(fens[0]) === epdOf(START_FEN));
</script>

{#if opening || (fromStart && !subtitle)}
	<p class="opening" class:subtitle title={opening ? `${opening.eco} ${opening.name}` : undefined}>
		{#if opening}
			<span class="eco tabular">{opening.eco}</span>
			<span class="name">{opening.name}</span>
		{:else}
			<span class="name start">Starting position</span>
		{/if}
	</p>
{:else if subtitle && fromStart}
	<!-- The line is kept until the opening has a name, so the title over it holds still. -->
	<p class="opening subtitle" aria-hidden="true">&nbsp;</p>
{/if}

<style>
	.opening {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		min-width: 0;
		margin: 0;
		padding: var(--space-2) var(--space-3);
		font-size: var(--text-sm);
		line-height: var(--leading-snug);
	}

	.eco {
		flex: none;
		color: var(--text-faint);
		font-weight: var(--weight-bold);
	}

	.name {
		overflow: hidden;
		color: var(--text-muted);
		font-weight: var(--weight-medium);
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.start {
		color: var(--text-faint);
		font-weight: var(--weight-regular);
	}

	@media (max-width: 759px) {
		.opening {
			padding: var(--space-1) var(--space-3) 0;
			font-size: var(--text-xs);
		}
	}

	.opening.subtitle {
		gap: var(--space-1);
		padding: 0;
		font-size: var(--text-xs);
		line-height: var(--leading-tight);
	}
</style>
