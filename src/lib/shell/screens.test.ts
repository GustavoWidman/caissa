import { describe, expect, it } from 'vitest';
import { moveOf, screenOf } from './screens.ts';

const at = (route: string, query = '') => screenOf(route, new URL(`https://caissa.test/${query}`));
const on = (route: string, path: string) => screenOf(route, new URL(`https://caissa.test${path}`));

describe('moveOf', () => {
	it('moves between two tabs, or into another tab from deep in one, as a section change', () => {
		expect(moveOf(at('/'), at('/puzzles'), false)).toBe('section');
		expect(moveOf(at('/review/[id]'), at('/analysis'), false)).toBe('section');
		expect(moveOf(at('/analysis'), at('/review/[id]'), true)).toBe('section');
	});

	it('pushes a deeper screen of the same tab and pops a shallower one', () => {
		expect(moveOf(at('/'), at('/play'), false)).toBe('push');
		expect(moveOf(at('/play'), at('/play/[id]'), false)).toBe('push');
		expect(moveOf(at('/more/appearance'), at('/more'), true)).toBe('pop');
		expect(moveOf(at('/more/appearance'), at('/more'), false)).toBe('pop');
	});

	it('decides between two screens of one depth by the way through history', () => {
		expect(moveOf(at('/p/[room]'), at('/play/[id]'), false)).toBe('push');
		expect(moveOf(at('/play/[id]'), at('/p/[room]'), true)).toBe('pop');
	});

	it('steps within a route by its step', () => {
		expect(moveOf(at('/play'), at('/play', '?step=options'), false)).toBe('step');
		expect(moveOf(at('/play', '?step=options'), at('/play'), true)).toBe('step-back');
		expect(moveOf(at('/review/[id]'), at('/review/[id]', '?step=moves'), false)).toBe('step');
	});

	it('leaves a change within one screen alone', () => {
		expect(moveOf(at('/play', '?opponent=pip'), at('/play', '?opponent=bram'), false)).toBe(null);
		expect(moveOf(at('/friend'), at('/p/[room]'), false)).toBe(null);
		expect(moveOf(on('/friend', '/friend'), on('/p/[room]', '/p/abc'), false)).toBe(null);
		expect(moveOf(on('/play/[id]', '/play/a'), on('/play/[id]', '/play/a'), false)).toBe(null);
	});

	it('swaps one game, review or room for another', () => {
		expect(moveOf(on('/play/[id]', '/play/a'), on('/play/[id]', '/play/b'), false)).toBe('swap');
		expect(moveOf(on('/review/[id]', '/review/a'), on('/review/[id]', '/review/b'), true)).toBe(
			'swap'
		);
	});
});
