<script lang="ts">
	import { onMount } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import type { ConflictSide, GameId } from '#lib/store/index.ts';
	import { session } from '#lib/sync/session.svelte.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { summarize } from '#lib/ui/games.ts';
	import Screen from '../Screen.svelte';
	import { versionOf } from './versions.ts';

	onMount(() => void session.refresh());

	const conflicts = $derived(session.account.kind === 'linked' ? session.account.conflicts : null);

	const SIDES = [
		{ side: 'local', label: 'This device', keep: 'Keep this device’s' },
		{ side: 'remote', label: 'Your other devices', keep: 'Keep the other' }
	] as const satisfies readonly { side: ConflictSide; label: string; keep: string }[];

	const STARTED = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

	let busy = $state(false);
	let failed = $state<GameId | null>(null);

	async function keep(id: GameId, side: ConflictSide) {
		busy = true;
		failed = null;
		try {
			await session.keep(id, side);
		} catch {
			failed = id;
		} finally {
			busy = false;
		}
	}
</script>

<Screen title="Games that differ">
	{#if conflicts?.length}
		<p class="lead">
			These games went one way on this device and another way on another. Keep one version of each.
		</p>
		{#each conflicts as conflict (conflict.id)}
			{@const game = summarize(conflict.local)}
			<section
				class="conflict"
				aria-labelledby="conflict-{conflict.id}"
				out:slide={{ duration: prefersReducedMotion.current ? 0 : 200 }}
			>
				<header>
					<Avatar name={game.opponent.name} face={game.face} size={32} />
					<span class="text">
						<h2 id="conflict-{conflict.id}">{game.opponent.name}</h2>
						<span class="meta">Started {STARTED.format(conflict.local.createdAt)}</span>
					</span>
				</header>
				<div class="versions">
					{#each SIDES as { side, label, keep: action } (side)}
						{@const version = versionOf(conflict[side])}
						<article class="version" aria-labelledby="conflict-{conflict.id}-{side}">
							<span class="board" aria-hidden="true">
								<Board
									fen={version.fen}
									orientation={game.you}
									movable={null}
									lastMove={version.lastMove}
									coordinates={false}
								/>
							</span>
							<span class="facts">
								<h3 id="conflict-{conflict.id}-{side}">{label}</h3>
								<span class="result">{version.result}</span>
								<span class="meta tabular">{version.moves}</span>
								<span class="meta">{version.played}</span>
								<span class="keep">
									<Button size="sm" disabled={busy} onclick={() => keep(conflict.id, side)}>
										{action}
									</Button>
								</span>
							</span>
						</article>
					{/each}
				</div>
				{#if failed === conflict.id}
					<p class="warn" role="alert">That did not save. Try again.</p>
				{/if}
			</section>
		{/each}
	{:else if conflicts}
		<p class="lead">No games differ between devices.</p>
		<Button href={resolve('/settings')}>Back to Settings</Button>
	{:else if session.account.kind === 'signed-out'}
		<p class="lead">This device does not sync.</p>
		<Button href={resolve('/settings')}>Settings</Button>
	{/if}
</Screen>

<style>
	.lead {
		color: var(--text-muted);
		line-height: var(--leading-body);
	}

	.conflict {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4);
		border-radius: var(--radius-lg);
		background: var(--surface);
	}

	header {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.text,
	.facts {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	h2 {
		font-size: var(--text-lg);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	h3 {
		font-size: var(--text-md);
	}

	.meta {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.result {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.versions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-3);
	}

	.version {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
	}

	.board {
		display: block;
		--board-radius: var(--radius-sm);
		pointer-events: none;
	}

	.keep {
		margin-top: var(--space-2);
	}

	/* A phone stacks the versions, each a small board beside its facts. */
	@media (max-width: 759px) {
		.versions {
			grid-template-columns: 1fr;
			gap: 0;
		}

		.version {
			flex-direction: row;
			align-items: center;
			padding: var(--space-3) 0;
		}

		.version + .version {
			border-top: 1px solid var(--border);
		}

		.version:last-child {
			padding-bottom: 0;
		}

		.board {
			flex: none;
			width: 7.5rem;
		}
	}

	.warn {
		color: var(--warning);
		font-size: var(--text-sm);
	}
</style>
