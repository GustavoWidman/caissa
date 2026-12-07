<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Color } from '#lib/chess/types.ts';
	import type { FaceSpec } from '#lib/faces/render.ts';
	import type { GameReview, MoveClass } from '#lib/review/index.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import ClassBadge from '#lib/ui/ClassBadge.svelte';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';

	interface Side {
		readonly name: string;
		readonly face?: FaceSpec | null;
	}

	interface Props {
		/** The review once every position has an evaluation; its figures refine as it runs. */
		review: GameReview | null;
		players: { readonly white: Side; readonly black: Side };
		/** Under the players, usually the evaluation graph. */
		graph?: Snippet;
	}

	let { review, players, graph }: Props = $props();

	const ROWS: readonly MoveClass[] = [
		'brilliant',
		'great',
		'best',
		'excellent',
		'good',
		'book',
		'forced',
		'inaccuracy',
		'mistake',
		'miss',
		'blunder'
	];

	const rows = $derived(
		ROWS.filter(
			(c) =>
				c !== 'forced' || (review && review.counts.white.forced + review.counts.black.forced > 0)
		)
	);

	const SIDES: readonly Color[] = ['white', 'black'];
</script>

<!-- Sized to show in full on a phone and in the card beside a board: the graph takes the height to spare. -->
<div class="summary">
	<div class="players">
		{#each SIDES as color (color)}
			<div class="player {color}">
				<span class="who">
					<Avatar name={players[color].name} face={players[color].face} size={28} />
					<span class="name">{players[color].name}</span>
				</span>
				<span class="accuracy tabular" aria-label="{players[color].name} accuracy">
					{#if review}<span class="settle">{review.accuracy[color].toFixed(1)}</span>{:else}–{/if}
				</span>
			</div>
		{/each}
		<span class="caption">Accuracy</span>
	</div>

	{#if graph}<div class="graph">{@render graph()}</div>{/if}

	<table class="counts">
		<tbody>
			{#each rows as moveClass (moveClass)}
				<tr>
					<td class="count tabular" style:color={MOVE_CLASSES[moveClass].color}>
						{#if review}<span class="settle">{review.counts.white[moveClass]}</span>{:else}–{/if}
					</td>
					<th scope="row">
						<span class="label">
							<ClassBadge {moveClass} size={18} />
							{MOVE_CLASSES[moveClass].label}
						</span>
					</th>
					<td class="count tabular" style:color={MOVE_CLASSES[moveClass].color}>
						{#if review}<span class="settle">{review.counts.black[moveClass]}</span>{:else}–{/if}
					</td>
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				{#each SIDES as color, i (color)}
					{#if i === 1}<th scope="row">Game rating</th>{/if}
					<td class="rating tabular">
						{#if review}<span class="settle">{review.performance[color]}</span>{:else}–{/if}
					</td>
				{/each}
			</tr>
		</tfoot>
	</table>
</div>

<style>
	.summary {
		flex: 1 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.summary > * {
		flex: none;
	}

	/* The two players either side of the caption their figures share. */
	.players {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		grid-template-rows: auto auto;
		align-items: center;
		column-gap: var(--space-2);
		row-gap: var(--space-1);
	}

	.player {
		display: grid;
		grid-row: 1 / 3;
		grid-template-rows: subgrid;
		justify-items: center;
		min-width: 0;
	}

	.player.black {
		grid-column: 3;
	}

	.who {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		max-width: 100%;
	}

	.name {
		min-width: 0;
		font-weight: var(--weight-medium);
		font-size: var(--text-sm);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.accuracy {
		min-width: 4rem;
		padding: var(--space-half) var(--space-2);
		border-radius: var(--radius-sm);
		font-size: var(--text-xl);
		font-family: var(--font-display);
		font-weight: var(--weight-heavy);
		text-align: center;
		line-height: var(--leading-tight);
	}

	.white .accuracy {
		background: var(--white-side);
		color: var(--black-side);
		border: 1px solid var(--border-strong);
	}

	.black .accuracy {
		background: var(--black-side);
		color: var(--white-side);
		border: 1px solid var(--border-strong);
	}

	.caption {
		grid-column: 2;
		grid-row: 2;
		color: var(--text-faint);
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
	}

	/* The graph takes the height the rest leaves, so nothing else stands apart. */
	.summary > .graph {
		--graph-height: 100%;
		flex: 1 1 4.5rem;
		min-height: 4.5rem;
		max-height: 14rem;
	}

	.counts {
		width: 100%;
		border-collapse: collapse;
	}

	.counts th {
		font-weight: var(--weight-medium);
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.counts td,
	.counts th {
		padding: var(--space-half) var(--space-1);
	}

	/* On a short phone the rows close up and the graph gives up height, so it all still shows. */
	@media (max-width: 759px) and (max-height: 700px) {
		.counts {
			line-height: var(--leading-tight);
		}

		.counts td,
		.counts th {
			padding-block: 1px;
		}

		.counts tbody tr:last-child > * {
			padding-bottom: 1px;
		}

		.summary > .graph {
			flex-basis: 3rem;
			min-height: 3rem;
		}
	}

	.count,
	.rating {
		width: 2.5rem;
		text-align: center;
		font-family: var(--font-display);
		font-weight: var(--weight-heavy);
	}

	/* The rule over the game rating stands as far from the last count as from the rating. */
	tbody tr:last-child > * {
		padding-bottom: var(--space-2);
	}

	tfoot th,
	tfoot td {
		border-top: 1px solid var(--border);
		padding-top: var(--space-2);
	}

	tfoot th {
		text-align: left;
	}

	.rating {
		color: var(--text);
		font-size: var(--text-lg);
	}

	.settle {
		display: inline-block;
		animation: settle var(--dur-slow) var(--ease) both;
	}

	@keyframes settle {
		from {
			opacity: 0;
			translate: 0 0.25em;
		}
	}
</style>
