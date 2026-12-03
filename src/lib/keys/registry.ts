import { isLetter, matches, parseCombo, type Combo, type KeyPress } from './combo.ts';

/** Where a shortcut applies. `over` is the game screen once the game has ended. */
export type Screen = 'game' | 'over' | 'review' | 'analysis' | 'puzzle';

export type ShortcutId =
	| 'help'
	| 'back'
	| 'forward'
	| 'start'
	| 'end'
	| 'flip'
	| 'hint'
	| 'takeback'
	| 'cancel'
	| 'evalBar'
	| 'aids'
	| 'undefended'
	| 'pinned'
	| 'checkable'
	| 'trapped'
	| 'draw'
	| 'resign'
	| 'review'
	| 'rematch'
	| 'newGame'
	| 'nextMoment'
	| 'nextPuzzle';

export interface Shortcut {
	readonly id: ShortcutId;
	readonly label: string;
	/** Every combo that triggers it; the sheet shows them all. */
	readonly combos: readonly Combo[];
	readonly screens: readonly Screen[] | 'all';
	/** Whether holding the key down repeats it. */
	readonly repeats: boolean;
	/** Whether it also answers on a touch-only device, where only the viewing keys do. */
	readonly touch: boolean;
}

const BOARD: readonly Screen[] = ['game', 'over', 'review', 'analysis'];

function shortcut(
	id: ShortcutId,
	keys: string,
	label: string,
	screens: Shortcut['screens'],
	{ repeats = false, touch = false } = {}
): Shortcut {
	return { id, label, combos: keys.split(' ').map(parseCombo), screens, repeats, touch };
}

export const SHORTCUTS: readonly Shortcut[] = [
	shortcut('back', 'ArrowLeft', 'Previous move', BOARD, { repeats: true, touch: true }),
	shortcut('forward', 'ArrowRight', 'Next move', BOARD, { repeats: true, touch: true }),
	shortcut('start', 'Home ArrowUp', 'First move', BOARD, { touch: true }),
	shortcut('end', 'End ArrowDown', 'Last move', BOARD, { touch: true }),
	shortcut('flip', 'F', 'Flip board', [...BOARD, 'puzzle'], { touch: true }),
	shortcut('nextMoment', 'Space N', 'Next mistake', ['review']),
	shortcut('hint', 'H', 'Hint', ['game', 'puzzle']),
	shortcut('nextPuzzle', 'N', 'Next puzzle', ['puzzle']),
	shortcut('takeback', 'Mod+Z', 'Take back', ['game']),
	shortcut('cancel', 'Escape', 'Cancel premoves', ['game'], { touch: true }),
	shortcut('aids', 'A', 'Aids', ['game']),
	shortcut('evalBar', 'E', 'Evaluation bar', ['game']),
	shortcut('undefended', 'Shift+1', 'Undefended pieces', ['game']),
	shortcut('pinned', 'Shift+2', 'Pinned pieces', ['game']),
	shortcut('checkable', 'Shift+3', 'Checkable king', ['game']),
	shortcut('trapped', 'Shift+4', 'Trapped pieces', ['game']),
	shortcut('draw', 'D', 'Offer draw', ['game']),
	shortcut('resign', 'Shift+R', 'Resign', ['game']),
	shortcut('review', 'Enter', 'Game review', ['over']),
	shortcut('rematch', 'R', 'Rematch', ['over']),
	shortcut('newGame', 'N', 'New game', ['over']),
	shortcut('help', '?', 'Keyboard shortcuts', 'all', { touch: true })
];

export const HELP = SHORTCUTS.find((s) => s.id === 'help')!;

export const appliesOn = (shortcut: Shortcut, screen: Screen | null): boolean =>
	shortcut.screens === 'all' || (screen !== null && shortcut.screens.includes(screen));

/**
 * The combos a shortcut answers to. While typed moves are on, a letter types a move, so
 * every letter shortcut without Ctrl or Cmd also needs Alt.
 */
export function combosOf(shortcut: Shortcut, typing: boolean): readonly Combo[] {
	return typing
		? shortcut.combos.map((combo) =>
				isLetter(combo) && !combo.mod ? { ...combo, alt: true } : combo
			)
		: shortcut.combos;
}

/** The shortcut on `screen` that a key press triggers, among those `available`. */
export function shortcutFor(
	press: KeyPress,
	screen: Screen | null,
	typing: boolean,
	available: (shortcut: Shortcut) => boolean
): Shortcut | undefined {
	return SHORTCUTS.find(
		(s) =>
			appliesOn(s, screen) &&
			available(s) &&
			combosOf(s, typing).some((combo) => matches(combo, press))
	);
}
