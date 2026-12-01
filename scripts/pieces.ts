/**
 * Downloads the piece sets from lichess into static/pieces/<set>/, one SVG per piece.
 * Each set's author and license are in static/pieces/LICENSES.md. Rerun to refresh.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SETS = ['cburnett', 'merida', 'chessnut', 'fantasy', 'spatial', 'celtic', 'mpchess'];
const PIECES = ['K', 'Q', 'R', 'B', 'N', 'P'].flatMap((p) => [`w${p}`, `b${p}`]);
const BASE = 'https://raw.githubusercontent.com/lichess-org/lila/master/public/piece';
const OUT = resolve(import.meta.dirname, '../static/pieces');

const jobs = SETS.flatMap((set) => PIECES.map((piece) => ({ set, piece })));
await Promise.all(
	jobs.map(async ({ set, piece }) => {
		const res = await fetch(`${BASE}/${set}/${piece}.svg`);
		if (!res.ok) throw new Error(`${set}/${piece}: HTTP ${res.status}`);
		const svg = await res.text();
		if (!svg.includes('<svg')) throw new Error(`${set}/${piece}: not an SVG`);
		mkdirSync(join(OUT, set), { recursive: true });
		writeFileSync(join(OUT, set, `${piece}.svg`), svg);
	})
);
console.log(`${jobs.length} pieces in ${OUT}`);
