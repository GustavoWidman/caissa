<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { GameRecord } from '#lib/store/index.ts';
	import { fade } from 'svelte/transition';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';
	import Result from './Result.svelte';
	import { summarize } from './games.ts';
	import { duration, easeOut } from './motion.ts';

	interface Props {
		game: GameRecord;
		/** The player's accuracy, once the game has a review. */
		accuracy?: number;
		/** After the main button, such as a download button. */
		extra?: Snippet;
	}

	let { game, accuracy, extra }: Props = $props();

	const row = $derived(summarize(game));
</script>

<!-- The whole row opens the game: its link's box stretches over the row. -->
<article class="game pressable">
	<Avatar name={row.opponent.name} face={row.face} size={36} />
	<div class="who">
		<span class="name">
			{row.opponent.name}
			{#if row.rating !== undefined}<span class="rating tabular">{row.rating}</span>{/if}
		</span>
		<span class="meta">
			<Result outcome={row.outcome} />
			<span aria-hidden="true">·</span>
			<span class="tabular">{row.moves} {row.moves === 1 ? 'move' : 'moves'}</span>
			<span aria-hidden="true">·</span>
			<span class="date">{row.date}</span>
			{#if accuracy !== undefined}
				<span
					class="accuracy tabular {row.you}"
					title="Your accuracy"
					in:fade={{ duration: duration('base'), easing: easeOut }}
				>
					{accuracy.toFixed(1)}
				</span>
			{/if}
		</span>
	</div>
	{#if extra}<div class="extra">{@render extra()}</div>{/if}
	<a class="open" class:resume={row.outcome === 'unfinished'} href={row.href}>
		<span class="label">{row.outcome === 'unfinished' ? 'Continue' : 'Review'}</span>
		<Icon name="chevron" size={16} />
	</a>
</article>

<style>
	.game {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 3.5rem;
		padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4);
		transition: var(--transition-control);
	}

	@media (hover: hover) {
		.game:hover {
			background: var(--surface-2);
		}
	}

	/* The row shows the press, which its link would otherwise dim at once. */
	.game .open:active {
		opacity: 1;
	}

	.who {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.name {
		min-width: 0;
		overflow: hidden;
		color: var(--text-strong);
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.rating {
		margin-left: var(--space-1);
		color: var(--text-muted);
		font-weight: var(--weight-regular);
	}

	.meta {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
		color: var(--text-faint);
		font-size: var(--text-sm);
		white-space: nowrap;
	}

	.meta :global(.result) {
		color: var(--text-muted);
	}

	.date {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* The player's accuracy, boxed in the colour they played, as the review boxes it. */
	.accuracy {
		margin-left: auto;
		padding: 0 var(--space-1);
		border: 1px solid var(--border-strong);
		border-radius: 4px;
		font-weight: var(--weight-bold);
		line-height: var(--leading-snug);
	}

	.accuracy.white {
		background: var(--white-side);
		color: var(--black-side);
	}

	.accuracy.black {
		background: var(--black-side);
		color: var(--white-side);
	}

	/* Over the row's stretched link, so they stay buttons of their own. */
	.extra {
		position: relative;
		z-index: var(--z-raised);
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}

	.open {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 2px;
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		text-decoration: none;
	}

	.open::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	.open.resume {
		color: var(--primary-text);
	}

	/* A phone keeps the line for the game: the chevron says the row opens it, the label is read. */
	@media (max-width: 480px) {
		.label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
	}

	@media (max-width: 400px) {
		.game {
			gap: var(--space-2);
			padding-inline: var(--space-3) var(--space-2);
		}
	}
</style>
