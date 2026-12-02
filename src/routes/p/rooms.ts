import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { readLocalJson, writeLocal } from '#lib/local.ts';
import { newInvite, openingTerms, type Terms } from '#lib/online/index.ts';
import { parseTerms } from '#lib/online/terms.ts';
import type { Assists, GameId, RoomRecord, Store } from '#lib/store/index.ts';
import { getStore } from '../store.ts';
import { lockRoom } from './locks.ts';

/** How long a room no game is left to finish in stays on this device. */
const STALE_MS = 2 * 86_400_000;
const TERMS_KEY = 'caissa.friendTerms';

let handed: RoomRecord | undefined;

/** The terms the host last opened a room with, or the player's own aids for both. */
export function lastTerms(assists: Assists): Terms {
	return parseTerms(readLocalJson(TERMS_KEY)) ?? openingTerms(assists);
}

export function rememberTerms(terms: Terms): void {
	writeLocal(TERMS_KEY, JSON.stringify(terms));
}

/** Makes a room as its host, with `terms` to open on, and shows its lobby. */
export async function hostRoom(terms: Terms): Promise<void> {
	const invite = newInvite();
	const room: RoomRecord = {
		room: invite.room,
		key: invite.key,
		role: 'host',
		terms,
		kept: null,
		updatedAt: Date.now()
	};
	handed = room;
	// No other tab knows the room yet; this one holds it before the store lists it.
	await lockRoom(invite.room);
	const store = await getStore();
	if (store) {
		await prune(store).catch(() => undefined);
		await store.rooms.put(room).catch(() => undefined);
	}
	await goto(resolve('/p/[room]', { room: invite.room }), { replaceState: true });
}

/** The room just made on this page, which a store that cannot save would otherwise lose. */
export function takeHandedRoom(name: string): RoomRecord | undefined {
	return handed?.room === name ? handed : undefined;
}

/** Forgets old rooms, but for one with a game still to finish. */
async function prune(store: Store) {
	const now = Date.now();
	for (const room of await store.rooms.list()) {
		if (now - room.updatedAt < STALE_MS) continue;
		const id = room.kept?.gameId;
		const game = id ? await store.games.get(id as GameId) : undefined;
		if (!game || game.result) await store.rooms.remove(room.room);
	}
}

/** The room a game against a friend was played in, while this device keeps it. */
export function roomOf(rooms: readonly RoomRecord[], gameId: string): RoomRecord | undefined {
	return rooms.find((r) => r.kept?.gameId === gameId);
}
