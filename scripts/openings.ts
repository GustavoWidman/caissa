/**
 * Builds src/lib/chess/openings.json from the lichess-org/chess-openings dataset (CC0).
 *
 * Output: { names: [eco, name][], positions: Record<epd, index into names> }. Every position
 * reached along a named line is listed, so a position inside a longer line still counts as
 * book. A position takes the name of the shortest named line that ends on it, or else of
 * the shortest line that passes through it.
 *
 * Rerun with `bun scripts/openings.ts`. The output is committed; the build does not fetch.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master';
const OUT = resolve(import.meta.dirname, '../src/lib/chess/openings.json');

type Line = { eco: string; name: string; sans: string[] };

const lines: Line[] = [];
for (const file of ['a', 'b', 'c', 'd', 'e']) {
	const res = await fetch(`${BASE}/${file}.tsv`);
	if (!res.ok) throw new Error(`${file}.tsv: HTTP ${res.status}`);
	for (const row of (await res.text()).trim().split('\n').slice(1)) {
		const [eco, name, pgn] = row.split('\t');
		if (!eco || !name || !pgn) throw new Error(`bad row: ${row}`);
		const sans = pgn.split(/\s+/).filter((t) => !/^\d+\.$/.test(t));
		lines.push({ eco, name, sans });
	}
}
lines.sort((a, b) => a.sans.length - b.sans.length);

const names: [string, string][] = [];
const exact = new Map<string, number>();
const passing = new Map<string, number>();

for (const line of lines) {
	const index = names.push([line.eco, line.name]) - 1;
	const pos = Chess.default();
	line.sans.forEach((san, i) => {
		const move = parseSan(pos, san);
		if (!move) throw new Error(`illegal ${san} in ${line.name}`);
		pos.play(move);
		const epd = makeFen(pos.toSetup(), { epd: true });
		if (i === line.sans.length - 1) {
			if (!exact.has(epd)) exact.set(epd, index);
		} else if (!passing.has(epd)) passing.set(epd, index);
	});
}

const positions: Record<string, number> = {};
for (const [epd, index] of passing) positions[epd] = index;
for (const [epd, index] of exact) positions[epd] = index;

writeFileSync(OUT, JSON.stringify({ names, positions }));
console.log(`${names.length} lines, ${Object.keys(positions).length} positions -> ${OUT}`);
