/**
 * Downloads piece sets from lichess, one SVG per piece.
 *
 *   bun scripts/pieces.ts                       the shipped sets into static/pieces/<set>/
 *   bun scripts/pieces.ts --out <dir> <set>...  any lichess sets into <dir>/<set>/, to compare
 *
 * Each shipped set's author and license are in static/pieces/LICENSES.md. Rerun to refresh.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

/** Keep in step with PieceSetId and PIECE_SETS. */
const SHIPPED = ['staunty', 'tatiana', 'gioco', 'cardinal', 'maestro', 'cburnett'];
const PIECES = ['K', 'Q', 'R', 'B', 'N', 'P'].flatMap((p) => [`w${p}`, `b${p}`]);
const BASE = 'https://raw.githubusercontent.com/lichess-org/lila/master/public/piece';

const { values, positionals } = parseArgs({
	options: { out: { type: 'string' } },
	allowPositionals: true
});
const out = values.out ? resolve(values.out) : resolve(import.meta.dirname, '../static/pieces');
const sets = positionals.length ? positionals : SHIPPED;

const jobs = sets.flatMap((set) => PIECES.map((piece) => ({ set, piece })));
await Promise.all(
	jobs.map(async ({ set, piece }) => {
		const res = await fetch(`${BASE}/${set}/${piece}.svg`);
		if (!res.ok) throw new Error(`${set}/${piece}: HTTP ${res.status}`);
		const svg = await res.text();
		if (!svg.includes('<svg')) throw new Error(`${set}/${piece}: not an SVG`);
		mkdirSync(join(out, set), { recursive: true });
		writeFileSync(join(out, set, `${piece}.svg`), svg);
	})
);
console.log(`${jobs.length} pieces in ${out}`);
