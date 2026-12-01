import { describe, expect, it } from 'vitest';
import type { Mark } from '#lib/chess/overlays.ts';
import { marksToShapes } from './overlays.ts';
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
const loose: Mark = { kind: 'undefended', square: 'e4', color: 'black', attacked: false };
const checkable: Mark = {
	kind: 'checkable',
	square: 'g8',
	color: 'black',
	checks: [{ from: 'c4', to: 'f7' }]
};

/** The badge classes on each square, in the order they sit from the corner. */
const badges = (marks: readonly Mark[]) =>
	Object.fromEntries(
		marksToShapes(marks).map((s) => [
			s.orig,
			[...s.customSvg!.html.matchAll(/class="aid aid-(\w+)"/g)].map((m) => m[1])
		])
	);

describe('marksToShapes', () => {
	it('gives each mark a badge on its piece and draws no lines', () => {
		const shapes = marksToShapes([pinned, loose, checkable]);
		expect(shapes.every((s) => !s.dest && !s.brush)).toBe(true);
		expect(badges([pinned, loose, checkable])).toEqual({
			c3: ['pinned'],
			e4: ['undefended'],
			g8: ['checkable']
		});
	});

	it('tells a hanging piece from a merely undefended one', () => {
		const html = marksToShapes([{ ...loose, attacked: true }])[0]!.customSvg!.html;
		expect(html).toContain('aid-hanging');
		expect(html).toContain(MARK_COLORS.hanging);
		expect(html).not.toContain(MARK_COLORS.undefended);
	});

	it('sets a piece’s badges side by side in a fixed order, once each', () => {
		const hangingC3: Mark = { ...loose, square: 'c3', attacked: true };
		expect(badges([trapped, pinned, hangingC3, pinned])).toEqual({
			c3: ['hanging', 'pinned', 'trapped']
		});
		const html = marksToShapes([trapped, pinned])[0]!.customSvg!.html;
		const xs = [...html.matchAll(/aid-\w+" transform="translate\((\d+)/g)].map((m) => Number(m[1]));
		expect(xs[1]).toBeGreaterThan(xs[0]!);
		expect(xs[1]! + 14).toBeLessThanOrEqual(100);
	});
});
