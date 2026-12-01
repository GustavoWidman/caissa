import { loadOpeningBook } from '#lib/chess/openings.ts';
import { createEngine } from '#lib/engine/index.ts';
import { playSound } from '#lib/sound/index.ts';
import type { GameRecord } from '#lib/store/index.ts';
import type { LiveState, LiveStore, SessionDeps } from './session.svelte.ts';

const key = (id: string) => `caissa.live.${id}`;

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
		} catch {}
	},
	clear(id) {
		try {
			localStorage.removeItem(key(id));
		} catch {}
	}
};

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
