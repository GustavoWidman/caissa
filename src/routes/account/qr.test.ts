import decodeQR from 'qr/decode.js';
import { describe, expect, it } from 'vitest';
import { syncLink } from '#lib/sync/keys.ts';
import { qrCode } from './qr.ts';

const LINK = syncLink('https://caissa.example.org', 'A'.repeat(42) + 'Q');

/**
 * Paints the code's path as a camera might see it: `scale` pixels a module, four modules of
 * margin, grey rather than black and white, with a little noise.
 */
function photograph(code: { size: number; path: string }, scale: number) {
	const side = (code.size + 8) * scale;
	const luma = new Uint8Array(side * side).fill(210);
	for (const [, x, y, w] of code.path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g))
		for (let dy = 0; dy < scale; dy++)
			for (let dx = 0; dx < Number(w) * scale; dx++)
				luma[((Number(y) + 4) * scale + dy) * side + (Number(x) + 4) * scale + dx] = 45;
	let seed = 7;
	const data = new Uint8Array(side * side * 4);
	luma.forEach((v, i) => {
		seed = (seed * 1103515245 + 12345) % 2 ** 31;
		const grey = Math.max(0, Math.min(255, v + (seed % 41) - 20));
		data.set([grey, grey, grey, 255], i * 4);
	});
	return { width: side, height: side, data };
}

describe('the code a device shows', () => {
	it('reads back as the link it carries', () => {
		const code = qrCode(LINK);
		expect(code.size).toBeGreaterThan(20);
		expect(decodeQR(photograph(code, 4))).toBe(LINK);
	});

	it('reads back when small in the frame', () => {
		expect(decodeQR(photograph(qrCode(LINK), 2))).toBe(LINK);
	});
});
