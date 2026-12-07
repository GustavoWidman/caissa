<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Color } from '#lib/chess/types.ts';
	import type { FaceSpec } from '#lib/faces/render.ts';
	import type { GameReview, MoveClass } from '#lib/review/index.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import ClassBadge from '#lib/ui/ClassBadge.svelte';
	import CoachBubble from '#lib/ui/CoachBubble.svelte';
	import Tally from '#lib/ui/Tally.svelte';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';
	import { gameVerdict } from './verdict.ts';

	interface Side {
		readonly name: string;
		readonly face?: FaceSpec | null;
	}

	interface Props {
		/** The review once every position has an evaluation; its figures refine as it runs. */
		review: GameReview | null;
		players: { readonly white: Side; readonly black: Side };
		/** The side the coach speaks to. */
		student: Color;
		/** Under the coach, usually the evaluation graph. */
		graph?: Snippet;
		/** The coach's bubble: from a face after it on a phone, before it on a card. */
		variant?: 'card' | 'speech';
	}

	let { review, players, student, graph, variant = 'card' }: Props = $props();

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

	const verdict = $derived(
		review
			? gameVerdict(review, student)
			: { headline: 'Let me look over your game.', body: 'The figures fill in as I go.' }
	);
</script>

<!-- Sized to show in full on a phone and in the card beside a board: the graph takes the height to spare. -->
<div class="summary">
	<!-- In a block of its own, so the bubble goes with the summary rather than fading over what follows. -->
	{#if players}
		<CoachBubble
			tone={review && review.accuracy[student] >= 80 ? 'praise' : 'neutral'}
			headline={verdict.headline}
			body={verdict.body}
			{variant}
			faceSize={44}
		/>
	{/if}

	{#if graph}<div class="graph">{@render graph()}</div>{/if}

	<!-- Each side's figures stand in its column, under its name. -->
	<table class="counts">
		<thead>
			<tr>
				<th class="corner"></th>
				{#each SIDES as color (color)}
					<th scope="col" class="player">
						<span class="who">
							<Avatar name={players[color].name} face={players[color].face} size={22} />
							<span class="name">{players[color].name}</span>
						</span>
					</th>
				{/each}
			</tr>
			<tr class="accuracy-row">
				<th scope="row">Accuracy</th>
				{#each SIDES as color (color)}
					<td>
						<span class="accuracy {color} tabular" aria-label="{players[color].name} accuracy">
							{#if review}<Tally value={review.accuracy[color]} digits={1} />{:else}–{/if}
						</span>
					</td>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as moveClass (moveClass)}
				<tr>
					<th scope="row">
						<span class="label">
							<ClassBadge {moveClass} size={18} />
							{MOVE_CLASSES[moveClass].label}
						</span>
					</th>
					{#each SIDES as color (color)}
						{@const count = review?.counts[color][moveClass]}
						<td
							class="count tabular"
							class:none={count === 0}
							style:--class={MOVE_CLASSES[moveClass].color}
						>
							{#if review}<Tally value={count!} />{:else}–{/if}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				<th scope="row">Game rating</th>
				{#each SIDES as color (color)}
					<td class="rating tabular">
						{#if review}<Tally value={review.performance[color]} />{:else}–{/if}
					</td>
				{/each}
			</tr>
		</tfoot>
	</table>
</div>

<style>
	.summary {
		--column: 5.25rem;
		flex: 1 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.summary > * {
		flex: none;
	}

	/* The graph takes the height the rest leaves, so nothing else stands apart. */
	.summary > .graph {
		--graph-height: 100%;
		flex: 1 1 4.5rem;
		min-height: 4.5rem;
		max-height: 10rem;
	}

	.counts {
		width: 100%;
		border-collapse: collapse;
		table-layout: fixed;
		line-height: var(--leading-tight);
	}

	.counts th,
	.counts td {
		height: 1.375rem;
		padding: 0 var(--space-1);
	}

	.counts th[scope='row'] {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		text-align: left;
	}

	.counts th[scope='col'],
	.counts td {
		width: var(--column);
		text-align: center;
	}

	/* The label column takes what the two figure columns leave. */
	.counts .corner {
		width: auto;
	}

	.who {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
		min-width: 0;
	}

	.name {
		max-width: 100%;
		overflow: hidden;
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		line-height: var(--leading-tight);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.counts .player {
		padding-bottom: var(--space-1);
	}

	.counts .accuracy-row > * {
		height: 2.75rem;
		padding-bottom: var(--space-2);
	}

	.counts .accuracy-row th {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
	}

	/* A raised key in each side's colour, its figure the summary's biggest. */
	.accuracy {
		display: block;
		padding: var(--space-2) 0;
		border-radius: var(--radius-md);
		font-family: var(--font-display);
		font-size: var(--text-xl);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-none);
	}

	.accuracy.white {
		background: var(--raised-white);
		box-shadow: var(--raised-white-shadow);
		color: var(--black-side);
	}

	.accuracy.black {
		background: var(--raised-black);
		box-shadow: var(--raised-black-shadow);
		color: var(--white-side);
	}

	.label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-width: 0;
		white-space: nowrap;
	}

	/* A count in its class's colour, quiet at nought. */
	.count {
		color: color-mix(in srgb, var(--class) 80%, var(--text-strong));
		font-family: var(--font-display);
		font-size: var(--text-md);
		font-weight: var(--weight-heavy);
	}

	.count.none {
		color: var(--text-faint);
		font-weight: var(--weight-bold);
	}

	.counts tfoot > tr > * {
		height: 2.25rem;
		border-top: 1px solid var(--border);
	}

	.counts tfoot th[scope='row'] {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
	}

	.rating {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-heavy);
	}

	/* On a shorter screen the rows close up and the graph gives up height, so it all still shows. */
	@media (max-height: 800px) {
		.counts th,
		.counts td {
			height: 1.25rem;
		}

		.counts .accuracy-row > * {
			height: 2.5rem;
		}

		.counts tfoot > tr > * {
			height: 2rem;
		}

		.accuracy {
			padding-block: 0.375rem;
		}

		.summary > .graph {
			flex-basis: 2.5rem;
			min-height: 2.5rem;
		}
	}

	@media (max-width: 759px) and (max-height: 700px) {
		.counts th,
		.counts td {
			height: 1.1875rem;
		}

		.summary > .graph {
			flex-basis: 2rem;
			min-height: 2rem;
		}
	}
</style>
