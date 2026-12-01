import { describe, expect, it } from 'vitest';
import type { Mark } from '#lib/chess/overlays.ts';
import { marksToShapes, marksToSquareClasses } from './overlays.ts';
import { MARK_COLORS } from './themes.ts';

const pinned: Mark = {
	kind: 'pinned',
	square: 'c3',
	color: 'white',
	by: 'b4',
	to: 'e1',
	absolute: true
};
const trapped: Mark = { kind: 'trapped', square: 'c3', color: 'white' };

describe('marksToShapes', () => {
	it('draws the pin line and one marker on the pinned piece', () => {
		const shapes = marksToShapes([pinned]);
		expect(shapes).toContainEqual({ orig: 'b4', dest: 'e1', brush: 'pin' });
		const markers = shapes.filter((s) => s.customSvg);
		expect(markers).toHaveLength(1);
		expect(markers[0]!.orig).toBe('c3');
		expect(markers[0]!.customSvg!.html).toContain(MARK_COLORS.pin);
	});

	it('sets a pinned and trapped piece’s markers side by side on its square', () => {
		const markers = marksToShapes([trapped, pinned, pinned]).filter((s) => s.customSvg);
		expect(markers).toHaveLength(1);
		const html = markers[0]!.customSvg!.html;
		expect(html.match(/<circle r="10"/g)).toHaveLength(2);
		expect(html).toContain(MARK_COLORS.pin);
		expect(html).toContain(MARK_COLORS.trapped);
	});

	it('draws nothing for an undefended piece, which is marked on its square', () => {
		const loose: Mark = { kind: 'undefended', square: 'e4', color: 'black', attacked: true };
		expect(marksToShapes([loose])).toEqual([]);
		expect(marksToSquareClasses([loose]).get('e4')).toBe('mark-undefended mark-attacked');
	});
});
