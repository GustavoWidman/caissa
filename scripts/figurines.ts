/**
 * Writes the figurines, the piece glyphs that stand in for a piece's letter in a move, into
 * src/lib/ui/figurines.ts, from the chess symbols U+2654 to U+265E of Noto Sans Symbols 2, and
 * the font's license beside them.
 *
 *   bun scripts/figurines.ts
 *
 * The font's source and license are in src/lib/ui/FIGURINES.md. Rerun to refresh.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import opentype from 'opentype.js';
import { format, resolveConfig } from 'prettier';

const SOURCE =
	'https://raw.githubusercontent.com/google/fonts/7b6724ac7ececc713e9ba93af309f7520c9a80a3/ofl/notosanssymbols2';
const OUT = resolve(import.meta.dirname, '../src/lib/ui/figurines.ts');
const LICENSE = resolve(import.meta.dirname, '../src/lib/ui/figurines.OFL.txt');

/** The code point of each piece's white symbol, drawn in outline; Black's solid one is six on. */
const WHITE = { K: 0x2654, Q: 0x2655, R: 0x2656, B: 0x2657, N: 0x2658 } as const;

async function get(name: string): Promise<Response> {
	const res = await fetch(`${SOURCE}/${name}`);
	if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
	return res;
}

const font = opentype.parse(await (await get('NotoSansSymbols2-Regular.ttf')).arrayBuffer());
const license = await (await get('OFL.txt')).text();

function glyph(code: number): opentype.Glyph {
	const found = font.charToGlyph(String.fromCodePoint(code));
	if (found.unicode !== code) throw new Error(`no glyph for U+${code.toString(16)}`);
	return found;
}

const glyphs = Object.entries(WHITE).map(([letter, code]) => ({
	letter,
	white: glyph(code),
	black: glyph(code + 6)
}));

// All the figurines share one box from the lowest foot to the highest top, so they stand
// on one baseline and keep their sizes to one another.
const all = glyphs.flatMap((g) => [g.white, g.black]);
const ascent = Math.max(...all.map((g) => g.getBoundingBox().y2));
const descent = -Math.min(...all.map((g) => g.getBoundingBox().y1));

function drawn(g: opentype.Glyph) {
	const box = g.getBoundingBox();
	// At one em to the font's units, from the glyph's left edge and the top of the box, y down.
	const d = g.getPath(-box.x1, ascent, font.unitsPerEm).toPathData(0);
	return { width: Math.round(box.x2 - box.x1), d };
}

const table = Object.fromEntries(
	glyphs.map((g) => [g.letter, { white: drawn(g.white), black: drawn(g.black) }])
);

const source = `// Written by scripts/figurines.ts from Noto Sans Symbols 2, under the SIL Open Font License
// 1.1: see FIGURINES.md beside this file.

import type { Color } from '#lib/chess/types.ts';

export type FigurinePiece = 'K' | 'Q' | 'R' | 'B' | 'N';

export interface Figurine {
	/** The glyph's width, in the font's units. */
	readonly width: number;
	/** SVG path data from the glyph's left edge and the top of the shared box, y down. */
	readonly d: string;
}

/** How far the shared box reaches above the baseline, in the font's units. */
export const FIGURINE_ASCENT = ${ascent};

/** How far the shared box reaches below the baseline, in the font's units. */
export const FIGURINE_DESCENT = ${descent};

/** Each piece in outline for White and solid for Black. */
export const FIGURINES: Readonly<Record<FigurinePiece, Readonly<Record<Color, Figurine>>>> = ${JSON.stringify(table)};
`;

const config = await resolveConfig(OUT);
writeFileSync(OUT, await format(source, { ...config, filepath: OUT }));
writeFileSync(LICENSE, license);
console.log(`${all.length} figurines in ${OUT}, ${ascent} over and ${descent} under the baseline`);
