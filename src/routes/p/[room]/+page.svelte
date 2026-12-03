<script lang="ts">
	import { untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { faceFrom, ownFaceSpec } from '#lib/faces/own.ts';
	import { browserDeps } from '#lib/game/browser.ts';
	import {
		OnlineMatch,
		inviteUrl,
		openLink,
		parseInvite,
		type Kept,
		type Terms
	} from '#lib/online/index.ts';
	import type { JsonObject } from '#lib/online/protocol.ts';
	import type { GameId, RoomRecord } from '#lib/store/index.ts';
	import { playerRating } from '#lib/store/rating.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import ConnectionChip from '#lib/ui/ConnectionChip.svelte';
	import NavBar from '#lib/ui/NavBar.svelte';
	import OpeningName from '#lib/ui/OpeningName.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Game from '../../play/[id]/Game.svelte';
	import { getStore } from '../../store.ts';
	import { lockRoom, releaseRoom } from '../locks.ts';
	import { dressFriend, friendName } from '../lobby.ts';
	import { rememberTerms, takeHandedRoom } from '../rooms.ts';
	import Lobby from './Lobby.svelte';
	import { showing } from '../showing.svelte.ts';

	let match = $state<OnlineMatch | null>(null);
	let room = $state<RoomRecord | null>(null);
	let missing = $state(false);
	/** Another tab or window of this browser has the room open. */
	let elsewhere = $state(false);
	let rating = $state<number | null>(null);

	const friendFace = $derived(faceFrom(match?.lobby.peer?.face));
	const friendSpec = $derived(friendFace ? ownFaceSpec(friendFace) : null);
	const link = $derived(
		room?.role === 'host' ? inviteUrl(page.url.origin, { room: room.room, key: room.key }) : null
	);

	$effect(() => {
		const name = page.params.room ?? '';
		let gone = false;
		let opened: OnlineMatch | undefined;
		const waiting = new AbortController();
		missing = false;
		elsewhere = false;
		void (async () => {
			// The key rides in the fragment, which no server sees. It leaves the address bar at
			// once, and stays only in this device's store of rooms.
			const fromLink = parseInvite(location.href);
			if (location.hash) untrack(() => replaceState(location.pathname, page.state));
			// One tab plays a room; this one waits for any other to let it go.
			if (!(await lockRoom(name))) {
				elsewhere = true;
				if (!(await lockRoom(name, waiting.signal))) return;
				elsewhere = false;
			}
			if (gone) return releaseRoom(name);
			const store = await getStore();
			let saved =
				(await store?.rooms.get(name).catch(() => undefined)) ?? takeHandedRoom(name) ?? null;
			if (!saved && fromLink?.room === name) {
				saved = {
					room: name,
					key: fromLink.key,
					role: 'guest',
					terms: null,
					kept: null,
					updatedAt: Date.now()
				};
				await store?.rooms.put(saved).catch(() => undefined);
			}
			if (gone) return;
			if (!saved) {
				missing = true;
				return;
			}
			const games = (await store?.games.list().catch(() => [])) ?? [];
			const own = playerRating(games);
			rating = own.games > 0 ? Math.round(own.rating) : null;
			const { kept } = saved;
			const record = kept?.gameId
				? ((await store?.games.get(kept.gameId as GameId).catch(() => undefined)) ?? null)
				: null;
			const wire = await openLink({
				invite: { room: saved.room, key: saved.key },
				role: saved.role
			});
			if (gone) return wire.close();
			let current: RoomRecord = saved;
			// Settles once the store has committed the room, or failed to.
			const keep = async (next: Partial<RoomRecord>) => {
				current = { ...current, ...next, updatedAt: Date.now() };
				room = current;
				await store?.rooms.put($state.snapshot(current) as RoomRecord).catch(() => undefined);
			};
			const { face, playerName } = untrack(() => settings.current);
			opened = new OnlineMatch({
				link: wire,
				role: saved.role,
				me: {
					name: playerName,
					face: face as unknown as JsonObject,
					...(rating === null ? {} : { rating })
				},
				app: __CAISSA_VERSION__,
				terms: saved.terms ?? undefined,
				deps: browserDeps((game) =>
					store?.games
						.put(dressFriend(game, faceFrom(opened?.lobby.peer?.face)))
						.catch(() => undefined)
				),
				resume: kept ? { ...kept, record } : undefined,
				// The match sends nothing until what it kept before is in the store.
				keep: (next: Kept) => keep({ kept: next })
			});
			room = current;
			match = opened;
			// For the host's next room, the terms it last opened one with.
			keepTerms = (terms) => {
				void keep({ terms });
				rememberTerms(terms);
			};
		})();
		return () => {
			gone = true;
			waiting.abort();
			opened?.close();
			releaseRoom(name);
			match = null;
		};
	});

	let keepTerms = (_terms: Terms) => {};

	// The friend's face and name go on their side of the game on screen, and so into every save.
	$effect(() => {
		const session = match?.session;
		if (!session) return;
		const record = untrack(() => session.record);
		const faced = dressFriend(record, friendFace);
		if (faced !== record) session.record = faced;
	});

	$effect(() => {
		showing.gameId = match?.session?.record.id ?? null;
		return () => (showing.gameId = null);
	});

	const you = $derived({
		name: settings.current.playerName,
		face: ownFaceSpec(settings.current.face),
		rating
	});

	const title = $derived(
		match?.session ? `vs ${friendName(match.lobby.peer?.name)}` : 'Play a friend'
	);
</script>

<NavBar {title} parent={resolve('/')}>
	{#snippet subtitle()}
		{#if match?.session}
			<OpeningName fens={match.session.fens.slice(0, match.session.ply + 1)} subtitle />
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if match?.session}<ConnectionChip state={match.connection} />{/if}
	{/snippet}
</NavBar>

{#if match?.session}
	{#key match.session}
		<Game session={match.session} {match} />
	{/key}
{:else if match}
	<div class="under-nav">
		<Page title="Play a friend" hideTitle>
			<Lobby {match} {link} {you} friendFace={friendSpec} onopening={(t) => keepTerms(t)} />
		</Page>
	</div>
{:else if elsewhere}
	<div class="under-nav">
		<Page title="Play a friend">
			<p class="elsewhere">
				This game is open in another tab or window. Close it there to play here.
			</p>
		</Page>
	</div>
{:else if missing}
	<div class="under-nav">
		<Page title="Play a friend">
			<div class="missing">
				<p>This link is missing its key. Ask your friend to send it again.</p>
				<Button variant="primary" href={resolve('/friend')} icon="link">Make a new link</Button>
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

	.elsewhere {
		color: var(--text-muted);
	}

	.missing {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-4);
		color: var(--text-muted);
	}
</style>
