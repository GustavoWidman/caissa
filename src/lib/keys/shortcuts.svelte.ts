import { on } from 'svelte/events';
import { MediaQuery } from 'svelte/reactivity';
import type { Fen, Uci } from '#lib/chess/types.ts';
import { settings } from '#lib/store/settings.svelte.ts';
import { ignored } from './guard.ts';
import { shortcutFor, type Screen, type Shortcut, type ShortcutId } from './registry.ts';
import { MOVE_CHAR, MOVE_START, readTyped, type Reading } from './typed.ts';

export interface Action {
	run(): void;
	/** Whether the action can run now. When it cannot, its key does nothing. */
	when?(): boolean;
}

export type Actions = Partial<Record<ShortcutId, Action>>;

export interface Bindings {
	readonly screen: () => Screen;
	readonly actions: Actions;
	/** Present on screens where typed moves play on the board. */
	readonly typing?: MoveTyping;
}

const MAX_TYPED = 8;

/** The move being typed on a board, kept for the position it was typed in. */
export class MoveTyping {
	#typed = $state<{ fen: Fen | null; text: string }>({ fen: null, text: '' });
	readonly #fen: () => Fen | null;
	readonly #play: (uci: Uci) => void;

	/** `fen` is the position a typed move plays in, or null while no move can be played. */
	constructor(fen: () => Fen | null, play: (uci: Uci) => void) {
		this.#fen = fen;
		this.#play = play;
	}

	get text(): string {
		const fen = this.#fen();
		return fen !== null && this.#typed.fen === fen ? this.#typed.text : '';
	}

	readonly reading: Reading | null = $derived.by(() => {
		const fen = this.#fen();
		const text = this.text;
		return fen && text ? readTyped(fen, text) : null;
	});

	/** Takes a key press as typing. Returns whether it was. */
	key(event: KeyboardEvent): boolean {
		const fen = this.#fen();
		if (!fen || event.ctrlKey || event.metaKey || event.altKey) return false;
		const text = this.text;
		const reading = this.reading;
		if (text && event.key === 'Escape') this.#typed = { fen, text: '' };
		else if (text && event.key === 'Backspace') this.#typed = { fen, text: text.slice(0, -1) };
		else if (text && event.key === 'Enter') {
			if (reading?.kind === 'open' && reading.enter) this.#commit(reading.enter.uci);
		} else if ((text ? MOVE_CHAR : MOVE_START).test(event.key)) {
			const next = (text + event.key).slice(0, MAX_TYPED);
			this.#typed = { fen, text: next };
			const now = readTyped(fen, next);
			if (now.kind === 'move') this.#commit(now.uci);
		} else return false;
		return true;
	}

	#commit(uci: Uci) {
		this.#typed = { fen: null, text: '' };
		this.#play(uci);
	}
}

/** Touch-only devices have no keyboard to press shortcuts on. */
export const keyboard = new MediaQuery('(any-pointer: fine)');

let current = $state.raw<Bindings | null>(null);

/** The bindings of the screen on show, for the shortcuts sheet. */
export const active = {
	get current(): Bindings | null {
		return current;
	}
};

export const runs = (action: Action | undefined): action is Action =>
	action !== undefined && (action.when?.() ?? true);

/** Whether a shortcut answers on this device. */
export const reachable = (shortcut: Shortcut): boolean => shortcut.touch || keyboard.current;

function dispatch(bindings: Bindings, event: KeyboardEvent) {
	if (ignored(event)) return;
	const typing = settings.current.typeMoves;
	if (typing && keyboard.current && bindings.typing?.key(event)) return event.preventDefault();
	const { actions } = bindings;
	const hit = shortcutFor(
		event,
		bindings.screen(),
		typing,
		(s) => reachable(s) && runs(actions[s.id])
	);
	if (!hit) return;
	event.preventDefault();
	if (!event.repeat || hit.repeats) actions[hit.id]!.run();
}

/** Listens for a screen's shortcuts while the calling component is mounted. */
export function useShortcuts(bindings: Bindings): void {
	$effect(() => {
		current = bindings;
		const off = on(window, 'keydown', (event) => dispatch(bindings, event));
		return () => {
			off();
			if (current === bindings) current = null;
		};
	});
}
