import { describe, expect, it } from 'vitest';
import { findMarks, type OverlayKind } from './overlays.ts';
import { START_FEN, parseFenText } from './position.ts';
import type { Fen } from './types.ts';

const fen = (text: string) => parseFenText(text)!;
const marks = (position: Fen, kind: OverlayKind) => findMarks(position, new Set([kind]));

describe('undefended', () => {
	it('marks an attacked knight that nothing defends', () => {
		const found = marks(fen('4k3/8/8/4n3/3P4/8/8/4K3 w - - 0 1'), 'undefended');
		expect(found).toContainEqual({
			kind: 'undefended',
			square: 'e5',
			color: 'black',
			attacked: true
		});
		expect(found).toContainEqual({
			kind: 'undefended',
			square: 'd4',
			color: 'white',
			attacked: false
		});
	});

	it('marks nothing when every piece is defended', () => {
		expect(marks(fen('4k3/3pp3/8/8/8/8/3PP3/4K3 w - - 0 1'), 'undefended')).toEqual([]);
	});
});

describe('pinned', () => {
	it('marks a knight pinned to its king on the e-file', () => {
		expect(marks(fen('4k3/4n3/8/8/8/8/8/4RK2 w - - 0 1'), 'pinned')).toEqual([
			{ kind: 'pinned', square: 'e7', color: 'black', by: 'e1', to: 'e8', absolute: true }
		]);
	});

	it('marks a knight pinned to its queen by a bishop as relative', () => {
		expect(marks(fen('4k3/3q4/2n5/1B6/8/8/8/4K3 w - - 0 1'), 'pinned')).toEqual([
			{ kind: 'pinned', square: 'c6', color: 'black', by: 'b5', to: 'd7', absolute: false }
		]);
	});

	it('does not call a rook in front of a rook pinned', () => {
		expect(marks(fen('4k3/8/8/8/8/8/8/R1r1rK2 w - - 0 1'), 'pinned')).toEqual([]);
	});

	it('marks nothing at the start', () => {
		expect(marks(START_FEN, 'pinned')).toEqual([]);
	});
});

describe('checkable', () => {
	it('lists the checks against the king of the side not to move', () => {
		expect(marks(fen('4k3/8/8/8/8/8/8/R3K3 b - - 0 1'), 'checkable')).toEqual([
			{ kind: 'checkable', square: 'e8', color: 'black', checks: [{ from: 'a1', to: 'a8' }] }
		]);
	});

	it('lists the checks the side to move has', () => {
		const found = marks(fen('4k3/8/8/8/8/8/8/R3K3 w - - 0 1'), 'checkable');
		expect(found).toEqual([
			{ kind: 'checkable', square: 'e8', color: 'black', checks: [{ from: 'a1', to: 'a8' }] }
		]);
	});

	it('skips a side when flipping the turn would be illegal', () => {
		const inCheck = fen('4k3/8/8/8/8/8/R3r3/4K3 w - - 0 1');
		expect(marks(inCheck, 'checkable')).toEqual([
			{ kind: 'checkable', square: 'e8', color: 'black', checks: [{ from: 'a2', to: 'e2' }] }
		]);
	});

	it('marks nothing at the start', () => {
		expect(marks(START_FEN, 'checkable')).toEqual([]);
	});
});

describe('trapped', () => {
	it('marks the bishop on a7 once b6 shuts it in', () => {
		const shut = fen('r3k3/B1p5/1p6/8/8/8/8/4K3 w - - 0 1');
		expect(marks(shut, 'trapped')).toEqual([{ kind: 'trapped', square: 'a7', color: 'white' }]);
	});

	it('does not mark the bishop while the diagonal is still open', () => {
		expect(marks(fen('r3k3/Bpp5/8/8/8/8/8/4K3 b - - 0 1'), 'trapped')).toEqual([]);
	});

	it('counts a capture of equal value as an escape', () => {
		expect(marks(fen('r3k3/B1p5/1n6/8/8/8/8/4K3 w - - 0 1'), 'trapped')).toEqual([]);
	});

	it('marks nothing at the start', () => {
		expect(marks(START_FEN, 'trapped')).toEqual([]);
	});
});
