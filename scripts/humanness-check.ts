/**
 * Measures how human the bots' move choice is: how often a bot plays the move a real player of
 * its rating played in the same position. It reads rated blitz and rapid games from a Lichess
 * PGN export, takes positions past the opening from players in each rating band, and has a bot
 * with no personality at the band's middle rating choose a move there, once picking among the
 * engine's lines and once with Maia. It also prints how often Maia's single likeliest move is
 * the one played.
 *
 *   bun scripts/humanness-check.ts <games.pgn> [--positions 400] [--seed 1]
 *
 * The games are not part of the repository. A slice of a monthly dump from
 * https://database.lichess.org works, and a month after Maia 3's training data (which ends in
 * July 2025) keeps its games out of the comparison:
 *
 *   curl -r 0-40000000 -o head.pgn.zst \
 *     https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst
 *   zstd -dc head.pgn.zst > head.pgn   # the cut-off end of the stream only costs its last game
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { makeFen } from 'chessops/fen';
import { parsePgn, startingPosition } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { chooseWithStyle } from '#lib/bots/choose.ts';
import { BOTS } from '#lib/bots/roster.ts';
import { baseStyle } from '#lib/bots/styles.ts';
import { uciOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import { MAIA_RANGE } from '#lib/maia/index.ts';
import { createNodeMaia } from '#lib/maia/node.ts';
import { mulberry32 } from '#lib/random.ts';

const { values: args, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		positions: { type: 'string', default: '400' },
		seed: { type: 'string', default: '1' }
	}
});
if (!positionals[0]) throw new Error('usage: bun scripts/humanness-check.ts <games.pgn>');

/** Bands by the mover's Lichess rating, each measured with a bot at its middle. */
const BANDS = [
	{ low: 600, high: 900 },
	{ low: 1000, high: 1300 },
	{ low: 1400, high: 1700 },
	{ low: 1800, high: 2000 },
	{ low: 2100, high: 2300 },
	{ low: 2400, high: 2700 }
];
/** Positions before this ply are left out: every bot plays them from its opening book. */
const FIRST_PLY = 16;
const PAST_THE_BOOK: readonly Uci[] = Array(80).fill('e2e4');

interface Sample {
	readonly positions: readonly Fen[];
	readonly played: Uci;
	readonly rating: number;
}

function samples(pgn: string): Sample[] {
	const out: Sample[] = [];
	for (const game of parsePgn(pgn)) {
		const event = game.headers.get('Event') ?? '';
		if (!/Rated (Blitz|Rapid) game/.test(event)) continue;
		const ratings = {
			white: Number(game.headers.get('WhiteElo')),
			black: Number(game.headers.get('BlackElo'))
		};
		const start = startingPosition(game.headers);
		if (start.isErr) continue;
		const pos = start.value;
		const positions: Fen[] = [makeFen(pos.toSetup()) as Fen];
		for (const node of game.moves.mainline()) {
			const move = parseSan(pos, node.san);
			if (!move || !('from' in move)) break;
			const uci = uciOf(pos, move);
			// One ply in ten, keeping the eight positions Maia reads.
			if (positions.length > FIRST_PLY && positions.length % 10 === 0)
				out.push({ positions: positions.slice(-8), played: uci, rating: ratings[pos.turn] });
			pos.play(move);
			positions.push(makeFen(pos.toSetup()) as Fen);
		}
	}
	return out;
}

const all = samples(readFileSync(positionals[0], 'utf8'));
const pick = mulberry32(Number(args.seed));
const engine = await createNodeEngine();
const maia = await createNodeMaia();
const bot = BOTS[0]!;

const rows: string[] = [];
for (const band of BANDS) {
	const pool = all.filter((s) => s.rating >= band.low && s.rating <= band.high);
	const chosen: Sample[] = [];
	for (let i = 0; i < Number(args.positions) && pool.length; i++)
		chosen.push(pool.splice(Math.floor(pick() * pool.length), 1)[0]!);
	const rating = Math.round((band.low + band.high) / 2);
	const engineStyle = { ...baseStyle(rating), maia: null };
	const elo = Math.min(MAIA_RANGE[1], Math.max(MAIA_RANGE[0], rating));
	const humanStyle = { ...baseStyle(rating), maia: { elo, temperature: 1 } };
	let byEngine = 0;
	let byMaia = 0;
	let maiaTop = 0;
	for (const [i, sample] of chosen.entries()) {
		const fen = sample.positions.at(-1)!;
		const base = {
			bot,
			fen,
			history: PAST_THE_BOOK,
			positions: sample.positions,
			engine,
			clockMs: null
		};
		const a = await chooseWithStyle({ ...base, random: mulberry32(i) }, engineStyle);
		const b = await chooseWithStyle({ ...base, maia, random: mulberry32(i) }, humanStyle);
		const top = (await maia.predict(sample.positions, elo, elo)).moves[0]![0];
		byEngine += +(a.uci === sample.played);
		byMaia += +(b.uci === sample.played);
		maiaTop += +(top === sample.played);
	}
	const pct = (n: number) => `${((100 * n) / Math.max(chosen.length, 1)).toFixed(1)}%`;
	rows.push(
		`| ${band.low}–${band.high} | ${chosen.length} | ${pct(byEngine)} | ${pct(byMaia)} | ${pct(maiaTop)} |`
	);
	console.error(`${band.low}–${band.high}: ${chosen.length} positions`);
}
engine.dispose();
maia.dispose();

console.log(
	[
		`From ${all.length} positions past ply ${FIRST_PLY} in rated blitz and rapid games.`,
		'',
		'| mover’s rating | positions | engine lines | Maia | Maia’s likeliest move |',
		'| --- | ---: | ---: | ---: | ---: |',
		...rows
	].join('\n')
);
