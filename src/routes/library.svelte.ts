import type { GameRecord } from '#lib/store/index.ts';
import { getStore } from './store.ts';

/** The games on this device, newest first, for the screens and the sidebar to share. */
class Library {
	/** Null until the first load. */
	games = $state.raw<GameRecord[] | null>(null);

	/** Reads the games again, as after a navigation, when a game may have been played. */
	async refresh(): Promise<void> {
		const store = await getStore();
		this.games = (await store?.games.list().catch(() => [])) ?? [];
	}
}

export const library = new Library();
