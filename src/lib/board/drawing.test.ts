import { describe, expect, it } from 'vitest';
import { draws, keyName, relayPress, type Press } from './drawing.ts';

const press = (button: number, keys: Partial<Press> = {}): Press => ({
	button,
	altKey: false,
	ctrlKey: false,
	shiftKey: false,
	metaKey: false,
	...keys
});

describe('relayPress', () => {
	it('turns a left press with the draw key into a plain right press', () => {
		expect(relayPress(press(0, { altKey: true }), 'alt')).toEqual(press(2));
		expect(relayPress(press(0, { metaKey: true }), 'meta')).toEqual(press(2));
	});

	it('keeps the other modifiers, so they still pick the colour', () => {
		expect(relayPress(press(0, { altKey: true, shiftKey: true }), 'alt')).toEqual(
			press(2, { shiftKey: true })
		);
		expect(relayPress(press(0, { shiftKey: true, ctrlKey: true }), 'shift')).toEqual(
			press(2, { ctrlKey: true })
		);
	});

	it('leaves a right press alone, so the draw key still colours a right-drag', () => {
		expect(relayPress(press(2, { altKey: true }), 'alt')).toBeNull();
		expect(draws(press(2), 'off')).toBe(true);
	});

	it('moves on a left press with a key that is not the draw key', () => {
		expect(relayPress(press(0, { altKey: true }), 'off')).toBeNull();
		expect(relayPress(press(0, { shiftKey: true }), 'alt')).toEqual(press(0));
		expect(draws(press(0, { altKey: true }), 'ctrl')).toBe(false);
		expect(draws(press(0), 'alt')).toBe(false);
	});
});

describe('keyName', () => {
	it('names the keys the way the platform prints them', () => {
		expect(keyName('alt', true)).toBe('Option');
		expect(keyName('meta', true)).toBe('Cmd');
		expect(keyName('alt', false)).toBe('Alt');
		expect(keyName('meta', false)).toBe('Win');
		expect(keyName('ctrl', true)).toBe('Ctrl');
	});
});
