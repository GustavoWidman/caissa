import { resolve } from '$app/paths';
import { go } from '#lib/shell/navigate.ts';
import { writeLocal } from '#lib/local.ts';
import type { GameRecord } from '#lib/store/index.ts';

/** The game opened last, as it began: it is saved only once it has a move. */
let launched: GameRecord | undefined;

/**
 * Opens a new game. A game opened from another, as a rematch, takes its place in the history,
 * so Back leaves both.
 */
export async function launch(game: GameRecord): Promise<void> {
	launched = structuredClone(game);
	await go(resolve('/play/[id]', { id: game.id }));
}

/**
 * The game opened last, when it is `id`, as it began. The game screen opens it from here until
 * it has a move and the store keeps it, Back included.
 */
export function launchedGame(id: string): GameRecord | undefined {
	return launched?.id === id ? structuredClone(launched) : undefined;
}

export interface SetupChoice {
	/** A bot id, or null for a friend on this device. */
	readonly bot: string | null;
	readonly color: 'white' | 'random' | 'black';
	readonly time: string;
}

const KEY = 'caissa.setup';

/** The opponent, colour and time picked last, so the setup screen opens on them. */
export function lastChoice(): Partial<SetupChoice> {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SetupChoice>;
	} catch {
		return {};
	}
}

export function rememberChoice(choice: SetupChoice): void {
	writeLocal(KEY, JSON.stringify(choice));
}
