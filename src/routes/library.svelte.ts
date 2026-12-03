import type { GameId, GameRecord, RoomRecord, Store } from '#lib/store/index.ts';
import { refOf } from '#lib/store/records.ts';
import { resolve } from '$app/paths';
import { getStore } from './store.ts';

/** Past this many games changed at once, as a sync's first pull, reading them all is quicker. */
const CHANGED_GAMES = 50;

/** The games on this device, newest first, for the screens and the sidebar to share. */
class Library {
	/** Null until the first load. */
	games = $state.raw<GameRecord[] | null>(null);
	/** The rooms for games against a friend, which an unfinished one continues in. */
	rooms = $state.raw<RoomRecord[]>([]);

	/** Reads the games again, as after a navigation, when a game may have been played. */
	async refresh(): Promise<void> {
		const store = await getStore();
		const [games, rooms] = await Promise.all([
			store?.games.list().catch(() => []),
			store?.rooms.list().catch(() => [])
		]);
		this.games = games ?? [];
		this.rooms = rooms ?? [];
	}

	/**
	 * Keeps the games current as writes change them, a sync's and another tab's included.
	 * Returns the function that stops it.
	 */
	watch(store: Store): () => void {
		return store.watch((keys) => {
			const ids = keys.map(refOf).flatMap((ref) => (ref.kind === 'game' ? [ref.id] : []));
			if (ids.length > CHANGED_GAMES) void this.refresh();
			else if (ids.length) void this.#update(store, ids);
		});
	}

	/** Reads only the games that changed, so a move in a game costs one read. */
	async #update(store: Store, ids: readonly GameId[]) {
		const changed = await Promise.all(ids.map((id) => store.games.get(id).catch(() => undefined)));
		if (!this.games) return;
		const games = new Map(this.games.map((game) => [game.id, game]));
		ids.forEach((id, i) => {
			const game = changed[i];
			if (game?.moves.length) games.set(id, game);
			else games.delete(id);
		});
		this.games = [...games.values()].sort((a, b) => b.createdAt - a.createdAt);
	}

	/** Where an unfinished game continues: its room, for a game against a friend. */
	continueHref(game: GameRecord, href: string): string {
		const room = this.rooms.find((r) => r.kept?.gameId === game.id);
		return room && !game.result ? resolve('/p/[room]', { room: room.room }) : href;
	}
}

export const library = new Library();
