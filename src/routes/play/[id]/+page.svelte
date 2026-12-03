<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { browserDeps } from '#lib/game/browser.ts';
	import { GameSession } from '#lib/game/session.svelte.ts';
	import type { GameId } from '#lib/store/index.ts';
	import Button from '#lib/ui/Button.svelte';
	import NavBar from '#lib/ui/NavBar.svelte';
	import OpeningName from '#lib/ui/OpeningName.svelte';
	import Page from '#lib/ui/Page.svelte';
	import { getStore } from '../../store.ts';
	import { roomOf } from '../../p/rooms.ts';
	import { launchedGame } from '../handoff.ts';
	import Game from './Game.svelte';

	let session = $state<GameSession | null>(null);
	let missing = $state(false);

	// A rematch navigates to another id on this same page, so the session follows the id.
	$effect(() => {
		const id = page.params.id ?? '';
		let current: GameSession | undefined;
		let gone = false;
		missing = false;
		void (async () => {
			const store = await getStore();
			const game =
				(await store?.games.get(id as GameId).catch(() => undefined)) ?? launchedGame(id);
			if (gone) return;
			if (!game || game.deleted) {
				missing = true;
				return;
			}
			// A game against a friend on another device goes on in its room.
			const friendly = game.white.kind === 'friend' || game.black.kind === 'friend';
			if (friendly && !game.result) {
				const room = roomOf((await store?.rooms.list().catch(() => [])) ?? [], game.id);
				if (gone) return;
				if (room)
					return void goto(resolve('/p/[room]', { room: room.room }), { replaceState: true });
			}
			current = new GameSession(
				game,
				browserDeps((record) => store?.games.put(record).catch(() => undefined))
			);
			session = current;
			current.start();
		})();
		return () => {
			gone = true;
			current?.dispose();
			session = null;
		};
	});
</script>

<NavBar title={session?.bot ? `vs ${session.bot.name}` : 'Game'} parent={resolve('/play')}>
	{#snippet subtitle()}
		{#if session}<OpeningName fens={session.fens.slice(0, session.ply + 1)} subtitle />{/if}
	{/snippet}
</NavBar>

{#if session}
	{#key session}
		<Game {session} />
	{/key}
{:else if missing}
	<div class="under-nav">
		<Page title="Game">
			<div class="missing">
				<p>This game is not on this device.</p>
				<Button variant="primary" href={resolve('/play')} icon="pawn">New game</Button>
			</div>
		</Page>
	</div>
{/if}

<style>
	@media (max-width: 759px) {
		.under-nav {
			padding-top: var(--navbar-height);
		}
	}

	.missing {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-4);
		color: var(--text-muted);
	}
</style>
