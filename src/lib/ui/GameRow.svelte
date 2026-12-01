<script lang="ts">
	import { resolve } from '$app/paths';
	import { botById } from '#lib/bots/roster.ts';
	import type { Color } from '#lib/chess/types.ts';
	import type { GameRecord, Player } from '#lib/store/index.ts';
	import Avatar from './Avatar.svelte';
	import Button from './Button.svelte';

	interface Props {
		game: GameRecord;
	}

	let { game }: Props = $props();

	/** The side the person played: the human one, or White in a game between two people. */
	const you: Color = $derived(
		game.black.kind === 'human' && game.white.kind !== 'human' ? 'black' : 'white'
	);
	const opponent: Player = $derived(you === 'white' ? game.black : game.white);
	const hue = $derived(opponent.kind === 'bot' ? botById(opponent.botId)?.hue : undefined);

	const outcome = $derived.by(() => {
		if (!game.result) return { key: 'live', label: 'In progress', mark: '•' } as const;
		if (game.result.winner === null) return { key: 'draw', label: 'Draw', mark: '=' } as const;
		return game.result.winner === you
			? ({ key: 'win', label: 'Won', mark: '+' } as const)
			: ({ key: 'loss', label: 'Lost', mark: '−' } as const);
	});

	const date = $derived(
		new Date(game.updatedAt).toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			year:
				new Date(game.updatedAt).getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
		})
	);
	const moves = $derived(Math.ceil(game.moves.length / 2));
</script>

<article class="game">
	<span class="result {outcome.key}" role="img" aria-label={outcome.label} title={outcome.label}>
		{outcome.mark}
	</span>
	<Avatar name={opponent.name} {hue} size={36} />
	<div class="who">
		<span class="name">
			{opponent.name}
			{#if opponent.kind === 'bot'}<span class="rating tabular">({opponent.rating})</span>{/if}
		</span>
		<span class="meta">
			<span class="side {you}" aria-label="You played {you}"></span>
			{date} · {moves}
			{moves === 1 ? 'move' : 'moves'}
		</span>
	</div>
	{#if game.result}
		<Button size="sm" href={resolve('/review/[id]', { id: game.id })}>Review</Button>
	{:else}
		<Button size="sm" variant="primary" href={resolve('/play/[id]', { id: game.id })}>
			Continue
		</Button>
	{/if}
</article>

<style>
	.game {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 3.75rem;
		padding: var(--space-2) var(--space-4);
	}

	.result {
		flex: none;
		display: grid;
		place-items: center;
		width: 1.5rem;
		height: 1.5rem;
		border-radius: var(--radius-sm);
		font-weight: 800;
		color: #fff;
		background: var(--text-faint);
	}

	.win {
		background: var(--primary);
	}

	.loss {
		background: var(--danger);
	}

	.live {
		background: var(--info);
	}

	.who {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.name {
		font-weight: 650;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.rating {
		color: var(--text-muted);
		font-weight: 500;
		font-size: var(--text-sm);
	}

	.meta {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		color: var(--text-faint);
		font-size: var(--text-xs);
		white-space: nowrap;
		overflow: hidden;
	}

	.side {
		width: 0.625rem;
		height: 0.625rem;
		border-radius: 2px;
		box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.25);
	}

	.side.white {
		background: var(--white-side);
	}

	.side.black {
		background: var(--black-side);
	}
</style>
