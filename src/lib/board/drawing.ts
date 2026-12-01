import type { DrawKeyId } from '#lib/store/index.ts';

export interface Press {
	readonly button: number;
	readonly altKey: boolean;
	readonly ctrlKey: boolean;
	readonly shiftKey: boolean;
	readonly metaKey: boolean;
}

const FLAG = { alt: 'altKey', ctrl: 'ctrlKey', shift: 'shiftKey', meta: 'metaKey' } as const;

/**
 * The mouse press chessground should see in place of `press`, or null to let it through.
 * Chessground draws on a right press, picking the colour from Shift or Ctrl and from Alt or
 * Cmd, and on any press with Shift. A left press with the draw key turns into a right press
 * without that key, so the key means "draw" and the other modifiers still pick the colour. A
 * left press with Shift, when Shift is not the draw key, drops the Shift and moves a piece.
 */
export function relayPress(press: Press, key: DrawKeyId): Press | null {
	if (press.button !== 0) return null;
	const { altKey, ctrlKey, shiftKey, metaKey } = press;
	const plain = { button: 0, altKey, ctrlKey, shiftKey, metaKey };
	if (key !== 'off' && press[FLAG[key]]) return { ...plain, button: 2, [FLAG[key]]: false };
	if (shiftKey) return { ...plain, shiftKey: false };
	return null;
}

/** Whether the press draws rather than moves, once relayed. */
export function draws(press: Press, key: DrawKeyId): boolean {
	return (relayPress(press, key) ?? press).button === 2;
}

const APPLE = /Mac|iPhone|iPad|iPod/.test(globalThis.navigator?.platform ?? '');

export function keyName(key: Exclude<DrawKeyId, 'off'>, apple = APPLE): string {
	if (key === 'alt') return apple ? 'Option' : 'Alt';
	if (key === 'meta') return apple ? 'Cmd' : 'Win';
	return key === 'ctrl' ? 'Ctrl' : 'Shift';
}
