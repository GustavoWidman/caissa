/**
 * A key and the modifiers held with it. `mod` is Cmd on Apple devices and Ctrl elsewhere;
 * either one matches, so a shortcut works whichever the hand reaches for.
 */
export interface Combo {
	/** An upper-case letter, a digit, or a `KeyboardEvent.key` name such as `ArrowLeft`. */
	readonly key: string;
	readonly mod: boolean;
	readonly alt: boolean;
	readonly shift: boolean;
}

/** The subset of a `KeyboardEvent` a combo reads. */
export interface KeyPress {
	readonly key: string;
	readonly code: string;
	readonly ctrlKey: boolean;
	readonly metaKey: boolean;
	readonly altKey: boolean;
	readonly shiftKey: boolean;
}

export const APPLE = /Mac|iPhone|iPad|iPod/.test(globalThis.navigator?.platform ?? '');

const NAMES: Readonly<Record<string, string>> = { Space: ' ', Esc: 'Escape' };
const LETTER = /^[A-Z]$/;
const DIGIT = /^\d$/;

/** Reads `Mod+Shift+R`, `Shift+1`, `ArrowLeft`, `Space` or `?`. */
export function parseCombo(text: string): Combo {
	const parts = text.split('+');
	const name = parts.pop()!;
	const mods = new Set(parts);
	for (const mod of mods)
		if (mod !== 'Mod' && mod !== 'Alt' && mod !== 'Shift')
			throw new Error(`unknown modifier ${mod} in ${text}`);
	const key = name.length === 1 ? name.toUpperCase() : (NAMES[name] ?? name);
	return { key, mod: mods.has('Mod'), alt: mods.has('Alt'), shift: mods.has('Shift') };
}

export const isLetter = (combo: Combo): boolean => LETTER.test(combo.key);

export function matches(combo: Combo, press: KeyPress): boolean {
	if (combo.mod !== (press.ctrlKey || press.metaKey) || combo.alt !== press.altKey) return false;
	// `?` sits on a shifted key on some layouts and an unshifted one on others.
	if (combo.key === '?') return press.key === '?';
	if (combo.shift !== press.shiftKey) return false;
	// Option on a Mac turns a letter into another character, and Shift turns a digit into a
	// symbol that differs by layout, so those match on the physical key.
	if (isLetter(combo))
		return press.altKey ? press.code === `Key${combo.key}` : press.key.toUpperCase() === combo.key;
	if (DIGIT.test(combo.key)) return press.code === `Digit${combo.key}`;
	return press.key === combo.key;
}

const SHOWN: Readonly<Record<string, string>> = {
	ArrowLeft: '←',
	ArrowRight: '→',
	ArrowUp: '↑',
	ArrowDown: '↓',
	Escape: 'Esc',
	' ': 'Space'
};

/** The keys to press, in order, named the way this platform's keyboard labels them. */
export function comboKeys(combo: Combo, apple = APPLE): string[] {
	const keys: string[] = [];
	if (combo.mod) keys.push(apple ? 'Cmd' : 'Ctrl');
	if (combo.alt) keys.push(apple ? 'Option' : 'Alt');
	if (combo.shift) keys.push('Shift');
	keys.push(SHOWN[combo.key] ?? combo.key);
	return keys;
}
