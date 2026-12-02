import { describe, expect, it } from 'vitest';
import { parseFenText, START_FEN } from '#lib/chess/position.ts';
import { comboKeys, matches, parseCombo, type KeyPress } from './combo.ts';
import { ignored } from './guard.ts';
import { SHORTCUTS, shortcutFor } from './registry.ts';
import { readTyped } from './typed.ts';

function press(key: string, init: Partial<KeyPress> = {}): KeyPress {
	const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : '';
	return {
		key,
		code,
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		shiftKey: false,
		...init
	};
}

describe('combos', () => {
	it('reads modifiers and named keys', () => {
		expect(parseCombo('Mod+Shift+R')).toEqual({ key: 'R', mod: true, alt: false, shift: true });
		expect(parseCombo('Space')).toEqual({ key: ' ', mod: false, alt: false, shift: false });
		expect(parseCombo('ArrowLeft').key).toBe('ArrowLeft');
		expect(() => parseCombo('Hyper+X')).toThrow();
	});

	it('matches a letter in either case only with exactly its modifiers', () => {
		const flip = parseCombo('F');
		expect(matches(flip, press('f'))).toBe(true);
		expect(matches(flip, press('F', { shiftKey: true }))).toBe(false);
		expect(matches(flip, press('f', { ctrlKey: true }))).toBe(false);
		expect(matches(parseCombo('Shift+R'), press('R', { shiftKey: true }))).toBe(true);
		expect(matches(parseCombo('Shift+R'), press('r'))).toBe(false);
	});

	it('takes Ctrl or Cmd for Mod', () => {
		const undo = parseCombo('Mod+Z');
		expect(matches(undo, press('z', { ctrlKey: true }))).toBe(true);
		expect(matches(undo, press('z', { metaKey: true }))).toBe(true);
		expect(matches(undo, press('z'))).toBe(false);
	});

	it('matches Option letters and shifted digits on the physical key', () => {
		expect(matches(parseCombo('Alt+F'), press('ƒ', { altKey: true, code: 'KeyF' }))).toBe(true);
		const first = parseCombo('Shift+1');
		expect(matches(first, press('!', { shiftKey: true, code: 'Digit1' }))).toBe(true);
		expect(matches(first, press('1', { code: 'Digit1' }))).toBe(false);
	});

	it('matches ? with or without Shift', () => {
		const help = parseCombo('?');
		expect(matches(help, press('?', { shiftKey: true }))).toBe(true);
		expect(matches(help, press('?'))).toBe(true);
		expect(matches(help, press('/'))).toBe(false);
	});

	it('names keys the way each platform labels them', () => {
		expect(comboKeys(parseCombo('Mod+Z'), true)).toEqual(['Cmd', 'Z']);
		expect(comboKeys(parseCombo('Mod+Z'), false)).toEqual(['Ctrl', 'Z']);
		expect(comboKeys(parseCombo('Alt+F'), true)).toEqual(['Option', 'F']);
		expect(comboKeys(parseCombo('Alt+F'), false)).toEqual(['Alt', 'F']);
		expect(comboKeys(parseCombo('ArrowLeft'))).toEqual(['←']);
	});
});

describe('the registry', () => {
	const all = () => true;

	it('finds the shortcut for a key on the screen it applies to', () => {
		expect(shortcutFor(press('f'), 'review', false, all)?.id).toBe('flip');
		expect(shortcutFor(press('h'), 'review', false, all)).toBeUndefined();
		expect(shortcutFor(press('Enter'), 'game', false, all)).toBeUndefined();
		expect(shortcutFor(press('Enter'), 'over', false, all)?.id).toBe('review');
	});

	it('moves letter shortcuts behind Alt while typed moves are on', () => {
		expect(shortcutFor(press('f'), 'game', true, all)).toBeUndefined();
		expect(shortcutFor(press('R', { shiftKey: true }), 'game', true, all)).toBeUndefined();
		const altF = press('ƒ', { altKey: true, code: 'KeyF' });
		expect(shortcutFor(altF, 'game', true, all)?.id).toBe('flip');
		expect(shortcutFor(press('ArrowLeft'), 'game', true, all)?.id).toBe('back');
		expect(shortcutFor(press('z', { metaKey: true }), 'game', true, all)?.id).toBe('takeback');
	});

	it('gives resign and draw no key that acts alone', () => {
		const ids = new Set(SHORTCUTS.map((s) => s.id));
		expect(ids.has('resign')).toBe(true);
		for (const key of 'abcdefghijklmnopqrstuvwxyz')
			expect(
				shortcutFor(press(key), 'game', false, all)?.id,
				`${key} should not end the game`
			).not.toBe('resign');
	});
});

describe('the input guard', () => {
	const event = (key: string, target: unknown, extra: object = {}) => ({
		key,
		isComposing: false,
		target,
		...extra
	});
	const body = { tagName: 'BODY', parentElement: null };

	it('lets key presses on the page through', () => {
		expect(ignored(event('f', body))).toBe(false);
		expect(ignored(event('Enter', body))).toBe(false);
	});

	it('leaves text fields alone', () => {
		expect(ignored(event('f', { tagName: 'INPUT', type: 'text' }))).toBe(true);
		expect(ignored(event('f', { tagName: 'TEXTAREA' }))).toBe(true);
		expect(ignored(event('f', { tagName: 'DIV', isContentEditable: true }))).toBe(true);
		expect(ignored(event('f', { tagName: 'INPUT', type: 'checkbox' }))).toBe(false);
	});

	it('leaves input-method composition alone', () => {
		expect(ignored(event('a', body, { isComposing: true }))).toBe(true);
		expect(ignored(event('Enter', body, { keyCode: 229 }))).toBe(true);
	});

	it('leaves an open dialog alone', () => {
		const dialog = { tagName: 'DIALOG', open: true, parentElement: body };
		expect(ignored(event('f', { tagName: 'BUTTON', parentElement: dialog }))).toBe(true);
		expect(ignored(event('f', { ...dialog, open: false }))).toBe(false);
	});

	it('lets Enter and Space press a focused control', () => {
		const button = { tagName: 'BUTTON', parentElement: body };
		expect(ignored(event('Enter', button))).toBe(true);
		expect(ignored(event(' ', button))).toBe(true);
		expect(ignored(event('ArrowLeft', button))).toBe(false);
		const radio = {
			tagName: 'DIV',
			getAttribute: (name: string) => (name === 'role' ? 'radio' : null)
		};
		expect(ignored(event('Enter', radio))).toBe(true);
	});
});

describe('typed moves', () => {
	const fen = (text: string) => parseFenText(text)!;

	it('plays a pawn move once it is complete', () => {
		expect(readTyped(START_FEN, 'e')).toEqual({ kind: 'open', enter: null });
		expect(readTyped(START_FEN, 'e4')).toMatchObject({ kind: 'move', uci: 'e2e4', san: 'e4' });
	});

	it('plays a piece move typed in either case', () => {
		expect(readTyped(START_FEN, 'N')).toEqual({ kind: 'open', enter: null });
		expect(readTyped(START_FEN, 'Nf')).toEqual({ kind: 'open', enter: null });
		expect(readTyped(START_FEN, 'Nf3')).toMatchObject({ kind: 'move', uci: 'g1f3' });
		expect(readTyped(START_FEN, 'nf3')).toMatchObject({ kind: 'move', uci: 'g1f3' });
	});

	it('reads UCI', () => {
		expect(readTyped(START_FEN, 'e2')).toEqual({ kind: 'open', enter: null });
		expect(readTyped(START_FEN, 'e2e4')).toMatchObject({ kind: 'move', uci: 'e2e4' });
		expect(readTyped(START_FEN, 'g1f3')).toMatchObject({ kind: 'move', uci: 'g1f3' });
	});

	it('reads captures with or without the x, and checks with or without the sign', () => {
		const open = fen('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
		expect(readTyped(open, 'exd5')).toMatchObject({ kind: 'move', uci: 'e4d5' });
		expect(readTyped(open, 'ed5')).toMatchObject({ kind: 'move', uci: 'e4d5' });
		const check = fen('rnbqkbnr/ppppp1pp/5p2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
		expect(readTyped(check, 'Qh5+')).toMatchObject({ kind: 'move', uci: 'd1h5', san: 'Qh5+' });
		expect(readTyped(check, 'Qh5')).toMatchObject({ kind: 'move', uci: 'd1h5' });
	});

	it('waits for the promotion piece', () => {
		const pawn = fen('8/4P3/8/8/8/8/k7/4K3 w - - 0 1');
		expect(readTyped(pawn, 'e8')).toEqual({ kind: 'open', enter: null });
		expect(readTyped(pawn, 'e8=Q')).toMatchObject({ kind: 'move', uci: 'e7e8q' });
		expect(readTyped(pawn, 'e8q')).toMatchObject({ kind: 'move', uci: 'e7e8q' });
		expect(readTyped(pawn, 'e8=N')).toMatchObject({ kind: 'move', uci: 'e7e8n' });
	});

	it('holds short castling for Enter while long castling is still possible', () => {
		const both = fen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
		expect(readTyped(both, 'O-O')).toMatchObject({ kind: 'open', enter: { uci: 'e1g1' } });
		expect(readTyped(both, 'O-O-O')).toMatchObject({ kind: 'move', uci: 'e1c1' });
		expect(readTyped(both, '0-0-0')).toMatchObject({ kind: 'move', uci: 'e1c1' });
		const short = fen('r3k2r/8/8/8/8/8/8/R3K2R w Kkq - 0 1');
		expect(readTyped(short, 'O-O')).toMatchObject({ kind: 'move', uci: 'e1g1' });
		expect(readTyped(short, 'o-o')).toMatchObject({ kind: 'move', uci: 'e1g1' });
	});

	it('names the moves when two knights reach one square', () => {
		const knights = fen('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1');
		expect(readTyped(knights, 'Nd2')).toEqual({ kind: 'ambiguous', options: ['Nbd2', 'Nfd2'] });
		expect(readTyped(knights, 'Nbd2')).toMatchObject({ kind: 'move', uci: 'b1d2' });
		expect(readTyped(knights, 'Nfd2')).toMatchObject({ kind: 'move', uci: 'f3d2' });
	});

	it('reads a lower-case b as the pawn and an upper-case B as the bishop', () => {
		const both = fen('4k3/8/8/8/8/2n5/1P6/K3B3 w - - 0 1');
		expect(readTyped(both, 'bxc3')).toMatchObject({ kind: 'move', uci: 'b2c3' });
		expect(readTyped(both, 'Bxc3')).toMatchObject({ kind: 'move', uci: 'e1c3' });
	});

	it('reports a move no piece can make', () => {
		expect(readTyped(START_FEN, 'Ke2')).toEqual({ kind: 'illegal' });
		expect(readTyped(START_FEN, 'e5')).toEqual({ kind: 'illegal' });
		const pawnOnly = fen('4k3/8/8/8/8/2n5/1P6/K7 w - - 0 1');
		expect(readTyped(pawnOnly, 'Bxc3')).toEqual({ kind: 'illegal' });
	});
});
