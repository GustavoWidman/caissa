<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Color } from '#lib/chess/types.ts';
	import type { GameReview, MoveClass } from '#lib/review/index.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import ClassBadge from '#lib/ui/ClassBadge.svelte';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';

	interface Side {
		readonly name: string;
		readonly hue?: number;
		readonly rating?: number;
	}

	interface Props {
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

<div class="summary">
	<div class="players">
		{#each SIDES as color (color)}
			<div class="player {color}">
				<Avatar
					name={players[color].name}
					hue={players[color].hue}
					rating={players[color].rating}
					size={40}
				/>
				<span class="name">{players[color].name}</span>
				<span class="accuracy tabular" aria-label="{players[color].name} accuracy">
					{review ? review.accuracy[color].toFixed(1) : '–'}
				</span>
				<span class="caption">Accuracy</span>
			</div>
		{/each}
	</div>

	{#if graph}{@render graph()}{/if}

	<table class="counts">
		<tbody>
			{#each rows as moveClass (moveClass)}
				<tr>
					<td class="count tabular" style:color={MOVE_CLASSES[moveClass].color}>
						{review?.counts.white[moveClass] ?? '–'}
					</td>
					<th scope="row">
						<span class="label">
							<ClassBadge {moveClass} size={20} />
							{MOVE_CLASSES[moveClass].label}
						</span>
					</th>
					<td class="count tabular" style:color={MOVE_CLASSES[moveClass].color}>
						{review?.counts.black[moveClass] ?? '–'}
					</td>
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				<td class="rating tabular">{review?.performance.white ?? '–'}</td>
				<th scope="row">Game rating</th>
				<td class="rating tabular">{review?.performance.black ?? '–'}</td>
			</tr>
		</tfoot>
	</table>

	{#if review?.opening}
		<p class="opening">
			<span class="eco">{review.opening.eco}</span>
			{review.opening.name}
		</p>
	{/if}
</div>

<style>
	.summary {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.players {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-3);
	}

	.player {
		display: grid;
		justify-items: center;
		gap: var(--space-1);
		min-width: 0;
	}

	.name {
		max-width: 100%;
		font-weight: 650;
		font-size: var(--text-sm);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.accuracy {
		min-width: 5.5rem;
		padding: var(--space-1) var(--space-3);
		border-radius: var(--radius-sm);
		font-size: var(--text-2xl);
		font-weight: 800;
		text-align: center;
		line-height: 1.2;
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
		color: var(--text-faint);
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.counts {
		width: 100%;
		border-collapse: collapse;
	}

	.counts th {
		font-weight: 600;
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
		padding: 0.3rem var(--space-1);
	}

	.count,
	.rating {
		width: 3.5rem;
		text-align: center;
		font-weight: 800;
	}

	tfoot th,
	tfoot td {
		border-top: 1px solid var(--border);
		padding-top: var(--space-3);
	}

	tfoot th {
		text-align: left;
	}

	.rating {
		color: var(--text);
		font-size: var(--text-lg);
	}

	.opening {
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.eco {
		margin-right: var(--space-1);
		color: var(--text-faint);
		font-weight: 700;
	}
</style>
