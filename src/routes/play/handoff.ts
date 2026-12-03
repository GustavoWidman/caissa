import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { writeLocal } from '#lib/local.ts';
import type { GameRecord } from '#lib/store/index.ts';

/** The game opened last, as it began: it is saved only once it has a move. */
let launched: GameRecord | undefined;

/**
 * Opens a new game. A game that replaces the one on screen, as a rematch does, takes its place
 * in the history, so Back leaves both.
 */
export async function launch(game: GameRecord, { replace = false } = {}): Promise<void> {
	launched = structuredClone(game);
	await goto(resolve('/play/[id]', { id: game.id }), { replaceState: replace });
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
