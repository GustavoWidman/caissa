/**
 * Measures how the bots open. Plays the first plies of many bot-against-bot games inside each
 * rating band and prints, per band, the first moves, the replies to 1.e4 and 1.d4, how many
 * games are still on a named line at ply 8, how often the first move is an oddity, and the most
 * common openings.
 *
 *   bun scripts/openings-check.ts [--games 200] [--plies 12] [--jobs 6] [--seed 1]
 *
 * Both players in a game come from the same band, drawn at random with the seed.
 */
import { parseArgs } from 'node:util';
import { BOTS, chooseMove, type Bot } from '#lib/bots/index.ts';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import { START_FEN, outcomeOf, play, sanOf } from '#lib/chess/position.ts';
import type { Fen } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import { mulberry32 } from '#lib/random.ts';

const BANDS: readonly { readonly name: string; readonly low: number; readonly high: number }[] = [
	{ name: '250-800', low: 0, high: 800 },
	{ name: '1000-1600', low: 1000, high: 1600 },
	{ name: '1800-2200', low: 1800, high: 2200 },
	{ name: '2500-3200', low: 2500, high: 9999 }
];

const ODD_FIRST_MOVES = new Set(['b4', 'g4', 'h4', 'a4', 'a3', 'h3', 'f3', 'Na3', 'Nh3']);
const BOOK_PLY = 8;

const { values: args } = parseArgs({
	options: {
		games: { type: 'string', default: '200' },
		plies: { type: 'string', default: '12' },
		jobs: { type: 'string', default: '6' },
		seed: { type: 'string', default: '1' }
	}
});

interface Opening {
	readonly sans: readonly string[];
	readonly fens: readonly Fen[];
}

const book = await loadOpeningBook();

async function opening(engine: Engine, white: Bot, black: Bot, seed: number): Promise<Opening> {
	await engine.newGame();
	const random = mulberry32(seed);
	const history = [];
	const sans: string[] = [];
	const fens: Fen[] = [START_FEN];
	while (history.length < Number(args.plies) && !outcomeOf(fens)) {
		const fen = fens.at(-1)!;
		const bot = history.length % 2 ? black : white;
		const { uci } = await chooseMove({ bot, fen, history, engine, random, clockMs: 10_000 });
		sans.push(sanOf(fen, uci));
		history.push(uci);
		fens.push(play(fen, uci));
	}
	return { sans, fens };
}

function share(counts: Map<string, number>, total: number, top: number): string {
	const sorted = [...counts].sort((a, b) => b[1] - a[1]);
	const shown = sorted.slice(0, top).map(([k, n]) => `${k} ${pct(n, total)}`);
	const rest = sorted.slice(top).reduce((sum, [, n]) => sum + n, 0);
	if (rest) shown.push(`other ${pct(rest, total)}`);
	return shown.join(', ') || '-';
}

const pct = (n: number, total: number) => `${Math.round((100 * n) / Math.max(total, 1))}%`;

function tally(values: readonly string[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
	return counts;
}

function family(fens: readonly Fen[]): string {
	const name = fens.reduce<string | undefined>(
		(found, fen) => book.opening(fen)?.name ?? found,
		undefined
	);
	return name?.split(':')[0] ?? 'none';
}

async function runBand(bots: readonly Bot[], bandSeed: number): Promise<Opening[]> {
	const pick = mulberry32(bandSeed);
	const pairs = Array.from({ length: Number(args.games) }, () => [
		bots[Math.floor(pick() * bots.length)]!,
		bots[Math.floor(pick() * bots.length)]!
	]);
	const results: Opening[] = [];
	let next = 0;
	await Promise.all(
		Array.from({ length: Number(args.jobs) }, async () => {
			const engine = await createNodeEngine();
			while (next < pairs.length) {
				const i = next++;
				const [white, black] = pairs[i]!;
				results[i] = await opening(engine, white!, black!, bandSeed * 100_000 + i);
			}
			engine.dispose();
		})
	);
	return results;
}

const rows: string[] = [];
const started = performance.now();
for (const [b, band] of BANDS.entries()) {
	const bots = BOTS.filter((bot) => bot.rating >= band.low && bot.rating <= band.high);
	const games = await runBand(bots, Number(args.seed) * 10 + b);
	const firsts = games.map((g) => g.sans[0]!);
	const replies = (move: string) => games.filter((g) => g.sans[0] === move).map((g) => g.sans[1]!);
	const inBook = games.filter((g) => g.fens[BOOK_PLY] && book.isBook(g.fens[BOOK_PLY])).length;
	const odd = firsts.filter((san) => ODD_FIRST_MOVES.has(san)).length;
	const e4 = replies('e4');
	const d4 = replies('d4');
	rows.push(
		`| ${band.name} | ${games.length} | ${share(tally(firsts), games.length, 5)} | ` +
			`${share(tally(e4), e4.length, 5)} | ${share(tally(d4), d4.length, 4)} | ` +
			`${pct(inBook, games.length)} | ${pct(odd, games.length)} | ` +
			`${share(tally(games.map((g) => family(g.fens))), games.length, 4)} |`
	);
	console.error(
		`${band.name}: ${games.length} games, ${((performance.now() - started) / 1000).toFixed(0)}s`
	);
}

console.log(
	[
		`| band | games | first move | after 1.e4 | after 1.d4 | named line at ply ${BOOK_PLY} | odd first move | openings |`,
		'| --- | --: | --- | --- | --- | --: | --: | --- |',
		...rows
	].join('\n')
);
