import type { GameRecord, RoomRecord } from '#lib/store/index.ts';
import { resolve } from '$app/paths';
import { getStore } from './store.ts';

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

	/** Where an unfinished game continues: its room, for a game against a friend. */
	continueHref(game: GameRecord, href: string): string {
		const room = this.rooms.find((r) => r.kept?.gameId === game.id);
		return room && !game.result ? resolve('/p/[room]', { room: room.room }) : href;
	}
}

export const library = new Library();
