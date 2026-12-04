import { describe, expect, it } from 'vitest';
import type { Fen } from '#lib/chess/types.ts';
import { MOVE_CLASSES, annotationShape, badgeOnBoard } from './classes.ts';
import { formatClock, formatLead, formatScore } from './format.ts';
import { materialOf } from './material.ts';

describe('formatClock', () => {
	it('shows minutes and seconds', () => {
		expect(formatClock(5 * 60_000)).toBe('5:00');
		expect(formatClock(61_999)).toBe('1:01');
		expect(formatClock(10_000)).toBe('0:10');
	});

	it('shows tenths under ten seconds', () => {
		expect(formatClock(9_999)).toBe('0:09.9');
		expect(formatClock(420)).toBe('0:00.4');
		expect(formatClock(-50)).toBe('0:00.0');
	});

	it('shows hours for long games', () => {
		expect(formatClock(90 * 60_000 + 5_000)).toBe('1:30:05');
	});
});

describe('eval bar', () => {
	it('prints pawns or mate distance', () => {
		expect(formatScore({ kind: 'cp', cp: -134 })).toBe('1.3');
		expect(formatScore({ kind: 'cp', cp: 1520 })).toBe('15');
		expect(formatScore({ kind: 'mate', winner: 'white', moves: 3 })).toBe('M3');
		expect(formatScore({ kind: 'mate', winner: 'black', moves: 0 })).toBe('0-1');
	});

	it('signs a lead only when Black leads by a shown amount', () => {
		expect(formatLead({ kind: 'cp', cp: -134 })).toBe('−1.3');
		expect(formatLead({ kind: 'cp', cp: 134 })).toBe('1.3');
		expect(formatLead({ kind: 'cp', cp: -4 })).toBe('0.0');
		expect(formatLead({ kind: 'mate', winner: 'black', moves: 3 })).toBe('−M3');
		expect(formatLead({ kind: 'mate', winner: 'white', moves: 3 })).toBe('M3');
		expect(formatLead({ kind: 'mate', winner: 'black', moves: 0 })).toBe('0-1');
	});
});

describe('materialOf', () => {
	it('lists what each side took and who is ahead', () => {
		const m = materialOf('r1bqkbnr/ppp1pppp/8/8/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1' as Fen);
		expect(m.captured.white).toEqual(['pawn', 'knight']);
		expect(m.captured.black).toEqual(['pawn']);
		expect(m.diff).toBe(3);
	});

	it('does not count a promotion as a capture', () => {
		const m = materialOf('4k3/8/8/8/8/8/8/QQ2K3 w - - 0 1' as Fen);
		expect(m.captured.black).not.toContain('queen');
	});
});

describe('annotationShape', () => {
	function bounds(html: string) {
		const [, x, y, scale] = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(html)!;
		const r = 10 * Number(scale);
		return { left: Number(x) - r, right: Number(x) + r, top: Number(y) - r };
	}

	it('draws the class badge on the square', () => {
		const shape = annotationShape('e4', 'blunder');
		expect(shape.orig).toBe('e4');
		expect(shape.customSvg?.html).toContain(MOVE_CLASSES.blunder.color);
	});

	it('overhangs the top-right corner of an inner square', () => {
		const b = bounds(annotationShape('e4', 'best').customSvg!.html);
		expect(b.right).toBeGreaterThan(100);
		expect(b.top).toBeLessThan(0);
	});

	it('stays on the board at the top-right edge as the viewer sees it', () => {
		const white = bounds(annotationShape('h8', 'best', 'white').customSvg!.html);
		expect(white.right).toBeLessThanOrEqual(100);
		expect(white.top).toBeGreaterThanOrEqual(0);
		const black = bounds(annotationShape('a1', 'best', 'black').customSvg!.html);
		expect(black.right).toBeLessThanOrEqual(100);
		expect(black.top).toBeGreaterThanOrEqual(0);
		expect(bounds(annotationShape('h8', 'best', 'black').customSvg!.html).right).toBeGreaterThan(
			100
		);
	});
});

describe('badgeOnBoard', () => {
	it('puts the badge where annotationShape draws it, in squares from the top-left', () => {
		const badge = badgeOnBoard('e4', 'white');
		expect(badge.x).toBeCloseTo(4.89);
		expect(badge.y).toBeCloseTo(4.11);
		expect(badge.radius).toBeCloseTo(0.21);
	});

	it('follows the orientation, edges included', () => {
		const flipped = badgeOnBoard('a1', 'black');
		expect(flipped.x).toBeCloseTo(7.78);
		expect(flipped.y).toBeCloseTo(0.22);
	});
});
