/**
 * Builds src/lib/chess/openings.json from the lichess-org/chess-openings dataset (CC0).
 *
 * Output: { names: [eco, name][], positions: Record<epd, [name, weight]> }. Every position
 * reached along a named line is listed, so a position inside a longer line still counts as
 * book. `name` indexes `names` for the shortest named line that ends on the position, or is -1
 * when no named line ends there.
 *
 * `weight` is how often players choose to reach the position, relative to the other positions
 * one move away from the same parent. The dataset has no game counts, so the weight starts from
 * the number of named lines through the position, raised to SHARPNESS, and the CURATED table
 * then corrects where line counts are known to mislead.
 *
 * Rerun with `bun scripts/openings.ts`. The output is committed; the build does not fetch.
 * It prints the share of each move at a few common positions, to check the curation against.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';
import { START_FEN, epdOf, legalMoves, play, sanOf } from '#lib/chess/position.ts';
import type { Fen } from '#lib/chess/types.ts';

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master';
const OUT = resolve(import.meta.dirname, '../src/lib/chess/openings.json');

/** Lifts lines that many sources name above sidelines that few do, beyond a linear count. */
const SHARPNESS = 1.2;

/**
 * Weight multipliers for the position after each line. Shares quoted are rough club-level
 * figures from general knowledge, not from a game database.
 */
const CURATED: readonly (readonly [line: string, multiplier: number, why: string])[] = [
	['e4', 0.77, 'about 45% of first moves; its many named sidelines overstate it'],
	['Nf3', 4.6, 'about 8% of first moves; the dataset names few Réti lines'],
	['c4', 1.9, 'about 7% of first moves'],
	['b4', 0.15, 'Polish: gambit-rich in the dataset, rare in play'],
	['f4', 0.25, 'Bird: gambit-rich in the dataset, rare in play'],
	['g4', 0.05, 'Grob: named mostly for its traps'],
	['h4', 0.1, 'Kádas: a curiosity'],
	['a4', 0.1, 'Ware: a curiosity'],
	['Nh3', 0.1, 'Amar: a curiosity'],
	['Na3', 0.1, 'Durkin: a curiosity'],
	['f3', 0.1, 'Barnes: weakens the king for nothing'],
	['e4 e5', 0.57, 'about 35% of replies to 1.e4'],
	['e4 c5', 1.25, 'about 25% of replies to 1.e4'],
	['e4 e6', 1.2, 'French: about 10% of replies to 1.e4'],
	['e4 c6', 2.1, 'Caro-Kann: about 8% of replies to 1.e4'],
	['e4 d5', 4.3, 'Scandinavian: about 6% of replies to 1.e4, few named lines'],
	['e4 e5 f4', 0.2, 'King’s Gambit: dozens of named lines, about 3% in club play'],
	['e4 e5 Bc4', 3, 'Bishop’s Opening: common at club level, few named lines'],
	['e4 e5 Nf3 f5', 0.15, 'Latvian Gambit: named for its traps'],
	['e4 e5 Nf3 Nc6 Bc4', 2.2, 'Italian Game: the most played club line'],
	['e4 e5 Nf3 Nc6 Bb5', 1.2, 'Ruy Lopez: the classical mainline'],
	['e4 e5 Nf3 Nc6 d4', 2.5, 'Scotch Game: popular at club level'],
	['e4 c5 Nf3', 1.2, 'the usual second move against the Sicilian'],
	['e4 c5 Nf3 d6 d4', 2, 'Open Sicilian'],
	['e4 c5 Nf3 Nc6 d4', 2, 'Open Sicilian'],
	['e4 c5 Nf3 e6 d4', 2, 'Open Sicilian'],
	['e4 c5 c3', 6, 'Alapin: a common club answer with few named lines'],
	['e4 c5 d4', 0.4, 'Smith-Morra: gambit-rich in the dataset'],
	['e4 c5 b4', 0.2, 'Wing Gambit: rare in play'],
	['e4 e6 d4 d5', 1.5, 'French mainline'],
	['e4 c6 d4 d5', 1.5, 'Caro-Kann mainline'],
	['e4 d5 exd5', 2, 'the usual answer to the Scandinavian'],
	['d4 d5', 1.8, 'about 45% of replies to 1.d4'],
	['d4 f5', 0.6, 'Dutch: gambit-rich in the dataset'],
	['d4 d5 c4', 0.8, "Queen's Gambit: about half of second moves, dozens of named lines"],
	['d4 d5 Nf3', 2.5, 'a common quiet move order'],
	['d4 d5 e3', 4, 'Colle and Stonewall setups, few named lines'],
	['d4 d5 Bf4', 40, 'London System: a club favourite with few named lines'],
	['d4 d5 Nf3 Nf6 Bf4', 15, 'London System'],
	['d4 Nf6 Nf3', 4, 'a common quiet move order'],
	['d4 Nf6 Nf3 e6 Bf4', 15, 'London System'],
	['d4 Nf6 Bf4', 150, 'London System: one named line, often played'],
	['d4 d5 e4', 0.1, 'Blackmar-Diemer Gambit: dozens of named lines, rare in play'],
	['d4 d5 c4 c6', 1.5, 'Slav Defense'],
	['d4 d5 c4 e6', 1.3, "Queen's Gambit Declined"],
	['d4 Nf6 c4 g6', 1.5, "King's Indian and Grünfeld"],
	['d4 Nf6 c4 g6 Nc3 Bg7', 1.5, "King's Indian Defense"],
	['d4 Nf6 g4', 0.05, 'a curiosity'],
	['c4 e5', 1.3, 'English: Reversed Sicilian']
];

type Line = { eco: string; name: string; sans: string[] };

const lines: Line[] = [];
for (const file of ['a', 'b', 'c', 'd', 'e']) {
	const res = await fetch(`${BASE}/${file}.tsv`);
	if (!res.ok) throw new Error(`${file}.tsv: HTTP ${res.status}`);
	for (const row of (await res.text()).trim().split('\n').slice(1)) {
		const [eco, name, pgn] = row.split('\t');
		if (!eco || !name || !pgn) throw new Error(`bad row: ${row}`);
		lines.push({ eco, name, sans: sansOf(pgn) });
	}
}
lines.sort((a, b) => a.sans.length - b.sans.length);

function sansOf(pgn: string): string[] {
	return pgn.split(/\s+/).filter((t) => t && !/^\d+\.$/.test(t));
}

/** The EPD after each move of a line from the start. */
function walk(sans: readonly string[], label: string): string[] {
	const pos = Chess.default();
	return sans.map((san) => {
		const move = parseSan(pos, san);
		if (!move) throw new Error(`illegal ${san} in ${label}`);
		pos.play(move);
		return makeFen(pos.toSetup(), { epd: true });
	});
}

const names: [string, string][] = [];
const exact = new Map<string, number>();
const through = new Map<string, number>();

for (const line of lines) {
	const index = names.push([line.eco, line.name]) - 1;
	const epds = walk(line.sans, line.name);
	for (const epd of epds) through.set(epd, (through.get(epd) ?? 0) + 1);
	const last = epds.at(-1)!;
	if (!exact.has(last)) exact.set(last, index);
}

const multiplier = new Map<string, number>();
for (const [line, factor] of CURATED) {
	const epd = walk(sansOf(line), line).at(-1)!;
	if (!through.has(epd)) throw new Error(`curated line ${line} is not in the book`);
	multiplier.set(epd, factor);
}

const round = (x: number) => Number(x.toPrecision(3));
const positions: Record<string, [number, number]> = {};
for (const [epd, count] of through)
	positions[epd] = [exact.get(epd) ?? -1, round(count ** SHARPNESS * (multiplier.get(epd) ?? 1))];

writeFileSync(OUT, JSON.stringify({ names, positions }));
console.log(`${names.length} lines, ${Object.keys(positions).length} positions -> ${OUT}`);

const REPORTED = [
	'',
	'e4',
	'd4',
	'e4 e5',
	'e4 e5 Nf3',
	'e4 e5 Nf3 Nc6',
	'e4 c5',
	'd4 d5',
	'd4 Nf6'
];
for (const line of REPORTED) {
	const fen = sansOf(line).reduce<Fen>(
		(at, san) =>
			play(
				at,
				legalMoves(at).find((uci) => sanOf(at, uci) === san)!
			),
		START_FEN
	);
	const options = legalMoves(fen).flatMap((uci) => {
		const weight = positions[epdOf(play(fen, uci))]?.[1];
		return weight ? [{ san: sanOf(fen, uci), weight }] : [];
	});
	const total = options.reduce((sum, o) => sum + o.weight, 0);
	const shares = options
		.sort((a, b) => b.weight - a.weight)
		.slice(0, 8)
		.map((o) => `${o.san} ${((100 * o.weight) / total).toFixed(1)}%`);
	console.log(`${line || 'start'}: ${shares.join(', ')}`);
}
