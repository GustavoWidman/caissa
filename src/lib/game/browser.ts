import { prefersReducedMotion } from 'svelte/motion';
import { flourishTiming } from '#lib/board/flourishes/index.ts';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import { createEngine } from '#lib/engine/index.ts';
import { writeLocal } from '#lib/local.ts';
import { playSound } from '#lib/sound/index.ts';
import type { GameRecord } from '#lib/store/index.ts';
import { settings } from '#lib/store/settings.svelte.ts';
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
	set: (id, state) => writeLocal(key(id), JSON.stringify(state)),
	clear: (id) => writeLocal(key(id), null)
};

export function browserDeps(save: (game: GameRecord) => unknown): SessionDeps {
	return {
		save,
		startEngine: () => createEngine(),
		// Loaded on demand: the runtime and the model come only with a game against a Maia bot.
		startMaia: async () => (await import('#lib/maia/browser.ts')).createMaia(),
		book: loadOpeningBook,
		random: Math.random,
		sound: (kind) => void playSound(kind),
		live: localLive,
		flourish: (moveClass) =>
			flourishTiming(moveClass, settings.current, prefersReducedMotion.current)
	};
}
