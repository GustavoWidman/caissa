import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { writeLocal } from '#lib/local.ts';
import type { GameRecord } from '#lib/store/index.ts';
import { getStore } from '../store.ts';

let handed: GameRecord | undefined;

/**
 * Saves a new game and opens it. A game that replaces the one on screen, as a rematch does,
 * takes its place in the history, so Back leaves both.
 */
export async function launch(game: GameRecord, { replace = false } = {}): Promise<void> {
	handed = game;
	await (await getStore())?.games.put(game).catch(() => undefined);
	await goto(resolve('/play/[id]', { id: game.id }), { replaceState: replace });
}

export function takeHandOff(id: string): GameRecord | undefined {
	if (handed?.id !== id) return undefined;
	const game = handed;
	handed = undefined;
	return game;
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
