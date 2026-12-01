import { loadOpeningBook } from '#lib/chess/openings.ts';
import { createEngine } from '#lib/engine/index.ts';
import { playSound } from '#lib/sound/index.ts';
import type { GameRecord } from '#lib/store/index.ts';
import type { LiveState, LiveStore, SessionDeps } from './session.svelte.ts';

const key = (id: string) => `caissa.live.${id}`;

/**
 * The live state of games in progress, in local storage. Losing it costs only precision: a
 * reload then times the turn from the record's last save.
 */
const localLive: LiveStore = {
	get(id) {
		try {
			const text = localStorage.getItem(key(id));
			return text ? (JSON.parse(text) as LiveState) : undefined;
		} catch {
			return undefined;
		}
	},
	set(id, state) {
		try {
			localStorage.setItem(key(id), JSON.stringify(state));
		} catch {
			// Full or blocked storage only loses the precision above.
		}
	},
	clear(id) {
		try {
			localStorage.removeItem(key(id));
		} catch {
			// As above.
		}
	}
};

/** A session's effects in the browser: Stockfish workers, synthesized sounds, local storage. */
export function browserDeps(save: (game: GameRecord) => unknown): SessionDeps {
	return {
		save,
		startEngine: () => createEngine(),
		book: loadOpeningBook,
		random: Math.random,
		sound: (kind) => void playSound(kind),
		live: localLive
	};
}
