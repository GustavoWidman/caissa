/**
 * Measures how each bot's personality shows in its moves. Every bot plays each position of the
 * suite in src/lib/bots/suite.ts several times, and opens a number of games from the start
 * against a bot of its own rating with no personality. Prints, per bot, the share of its
 * middlegame moves that aim at the king, sacrifice, trade, capture, win material by a simple
 * count, threaten a loose piece, set
 * a trap or look odd; the share of its moves in lost positions that set a trap; and, from the
 * openings, how often the bot offers a pawn with a book move (a gambit), castles in its first
 * ten moves, and how many plies it stays in the book.
 *
 *   bun scripts/personalities-check.ts [--samples 3] [--openings 16] [--jobs 6] [--bots pip,otto]
 *                                      [--engine-only]
 *
 * Bots within Maia's range play with Maia, as in the app; `--engine-only` makes every bot pick
 * among the engine's lines instead.
 *
 * Traps are judged the same way for every bot: the move is searched to 10,000 nodes, and it is
 * a trap when the opponent's most natural reply loses at least TRAP_GAIN against the engine's.
 */
import { parseArgs } from 'node:util';
import { chooseWithStyle, TRAP_GAIN, trapGain, valueFor } from '#lib/bots/choose.ts';
import { featuresOf } from '#lib/bots/features.ts';
import { BANDS, BOTS, PERSONALITY_NAMES, type Bot } from '#lib/bots/roster.ts';
import { baseStyle, styleOf } from '#lib/bots/styles.ts';
import { SUITE } from '#lib/bots/suite.ts';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import { START_FEN, outcomeOf, play, positionOf, turnOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import type { Maia } from '#lib/maia/index.ts';
import { createNodeMaia } from '#lib/maia/node.ts';
import { mulberry32 } from '#lib/random.ts';

const { values: args } = parseArgs({
	options: {
		samples: { type: 'string', default: '3' },
		openings: { type: 'string', default: '16' },
		jobs: { type: 'string', default: '6' },
		bots: { type: 'string' },
		seed: { type: 'string', default: '1' },
		'engine-only': { type: 'boolean', default: false }
	}
});

/** Stands in for a game history long enough that no bot is still in its book. */
const PAST_THE_BOOK: readonly Uci[] = Array(80).fill('e2e4');
const OPENING_PLIES = 20;
const MEASURE_NODES = 10_000;

const book = await loadOpeningBook();

interface Tendencies {
	moves: number;
	king: number;
	sacrifice: number;
	trade: number;
	capture: number;
	grab: number;
	threat: number;
	trap: number;
	odd: number;
	lostMoves: number;
	lostTrap: number;
	openings: number;
	gambit: number;
	castled: number;
	bookPlies: number;
}

async function isTrap(measure: Engine, fen: Fen, uci: Uci): Promise<boolean> {
	const side = turnOf(fen);
	const result = await measure.search({
		fen,
		limit: { kind: 'nodes', nodes: MEASURE_NODES },
		searchMoves: [uci]
	});
	const line = result.lines[0];
	if (!line || line.score.kind === 'mate') return false;
	const value = valueFor(line.score, side);
	return (await trapGain(measure, fen, uci, value, line.pv[1])) >= TRAP_GAIN;
}

async function measureBot(
	bot: Bot,
	engine: Engine,
	measure: Engine,
	maia: Maia | undefined
): Promise<Tendencies> {
	const t: Tendencies = {
		moves: 0,
		king: 0,
		sacrifice: 0,
		trade: 0,
		capture: 0,
		grab: 0,
		threat: 0,
		trap: 0,
		odd: 0,
		lostMoves: 0,
		lostTrap: 0,
		openings: 0,
		gambit: 0,
		castled: 0,
		bookPlies: 0
	};
	const style = styleOf(bot.id);
	const samples = Number(args.samples);
	const seed = Number(args.seed);
	const pick = (fen: Fen, s: number) =>
		chooseWithStyle(
			{
				bot,
				fen,
				history: PAST_THE_BOOK,
				engine,
				maia,
				random: mulberry32(seed * 7919 + s),
				clockMs: null
			},
			style
		);

	const middlegames = [...SUITE.balanced, ...SUITE.trades, ...SUITE.sacrifices];
	for (const [p, fen] of middlegames.entries()) {
		for (let s = 0; s < samples; s++) {
			const { uci } = await pick(fen, p * 100 + s);
			const f = featuresOf(fen, uci);
			t.moves++;
			t.king += +f.kingZone;
			t.sacrifice += +f.sacrifice;
			t.trade += +f.trade;
			t.capture += +f.capture;
			t.grab += +(f.net >= 1);
			t.threat += +f.threat;
			t.odd += +f.odd;
			t.trap += +(await isTrap(measure, fen, uci));
		}
	}
	for (const [p, fen] of SUITE.lost.entries()) {
		for (let s = 0; s < samples; s++) {
			const { uci } = await pick(fen, 50_000 + p * 100 + s);
			t.lostMoves++;
			t.lostTrap += +(await isTrap(measure, fen, uci));
		}
	}

	// The opponent keeps to the book as long as it can, so the bot is the one that leaves it.
	const neutral = { ...baseStyle(bot.rating), bookPlies: OPENING_PLIES, maia: style.maia };
	for (let g = 0; g < Number(args.openings); g++) {
		await engine.newGame();
		const random = mulberry32(seed * 104_729 + g);
		const botSide = g % 2 ? 'black' : 'white';
		const history: Uci[] = [];
		const fens: Fen[] = [START_FEN];
		let inBook = true;
		let castled = false;
		let gambit = false;
		while (history.length < OPENING_PLIES && !outcomeOf(fens)) {
			const fen = fens.at(-1)!;
			const own = turnOf(fen) === botSide;
			const { uci } = await chooseWithStyle(
				{ bot, fen, history, positions: fens, engine, maia, random, clockMs: null },
				own ? style : neutral
			);
			const f = own ? featuresOf(fen, uci) : undefined;
			if (f?.castle && positionOf(fen).fullmoves <= 10) castled = true;
			history.push(uci);
			fens.push(play(fen, uci));
			if (f?.pawn && f.net <= -1 && book.isBook(fens.at(-1)!)) gambit = true;
			if (inBook && book.isBook(fens.at(-1)!)) t.bookPlies += own ? 1 : 0;
			else inBook = false;
		}
		t.openings++;
		t.castled += +castled;
		t.gambit += +gambit;
	}
	return t;
}

const bots = args.bots ? args.bots.split(',').map((id) => BOTS.find((b) => b.id === id)!) : BOTS;
const measured = new Map<Bot, Tendencies>();
const started = performance.now();
let next = 0;
await Promise.all(
	Array.from({ length: Number(args.jobs) }, async () => {
		const engine = await createNodeEngine();
		const measure = await createNodeEngine();
		const maia = args['engine-only'] ? undefined : await createNodeMaia();
		while (next < bots.length) {
			const bot = bots[next++]!;
			if (!bot.personality) continue;
			measured.set(bot, await measureBot(bot, engine, measure, maia));
			const elapsed = ((performance.now() - started) / 1000).toFixed(0);
			console.error(`${bot.name}: ${elapsed}s`);
		}
		engine.dispose();
		measure.dispose();
		maia?.dispose();
	})
);

const pct = (n: number, total: number) => `${Math.round((100 * n) / Math.max(total, 1))}%`;
const header = [
	'| bot | rating | personality | king | sacrifice | trade | capture | wins material | threat | trap | odd | trap when lost | gambit | castled by 10 | book plies |',
	'| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'
];
const row = (label: string, rating: string, personality: string, t: Tendencies) =>
	`| ${label} | ${rating} | ${personality} | ${pct(t.king, t.moves)} | ${pct(t.sacrifice, t.moves)} | ` +
	`${pct(t.trade, t.moves)} | ${pct(t.capture, t.moves)} | ${pct(t.grab, t.moves)} | ` +
	`${pct(t.threat, t.moves)} | ` +
	`${pct(t.trap, t.moves)} | ${pct(t.odd, t.moves)} | ${pct(t.lostTrap, t.lostMoves)} | ` +
	`${pct(t.gambit, t.openings)} | ${pct(t.castled, t.openings)} | ${(t.bookPlies / Math.max(t.openings, 1)).toFixed(1)} |`;

const out: string[] = [];
for (const band of BANDS) {
	const inBand = bots.filter((b) => b.band === band.id && measured.has(b));
	if (!inBand.length) continue;
	out.push(`### ${band.label}`, '', ...header);
	for (const b of inBand)
		out.push(row(b.name, String(b.rating), PERSONALITY_NAMES[b.personality!], measured.get(b)!));
	out.push('');
}

const byPersonality = new Map<string, Tendencies>();
for (const [b, t] of measured) {
	const sum = byPersonality.get(b.personality!) ?? zero(t);
	for (const key of Object.keys(t) as (keyof Tendencies)[]) sum[key] += t[key];
	byPersonality.set(b.personality!, sum);
}
out.push('### all bands', '', ...header);
for (const [p, t] of [...byPersonality].sort(([a], [b]) => a.localeCompare(b)))
	out.push(row(PERSONALITY_NAMES[p as keyof typeof PERSONALITY_NAMES], '', '', t));
console.log(out.join('\n'));

function zero(t: Tendencies): Tendencies {
	return Object.fromEntries(Object.keys(t).map((k) => [k, 0])) as unknown as Tendencies;
}
