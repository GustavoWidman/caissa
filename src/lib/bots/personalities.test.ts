import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import { START_FEN, play, replay, turnOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import type { Maia } from '#lib/maia/index.ts';
import { createNodeMaia } from '#lib/maia/node.ts';
import { mulberry32 } from '#lib/random.ts';
import { TRAP_GAIN, chooseWithStyle, trapGain, valueFor } from './choose.ts';
import { featuresOf, type MoveFeatures } from './features.ts';
import { BOTS, type Personality } from './roster.ts';
import { styleFor } from './styles.ts';
import { SUITE } from './suite.ts';

/** Every personality is compared at this one strength. */
const RATING = 1600;
const PAST_THE_BOOK: readonly Uci[] = Array(80).fill('e2e4');

let engine: Engine;
let maia: Maia;
/** Maia for the describe block that plays with it, none for the one that plays from the engine. */
let current: Maia | undefined;
beforeAll(async () => {
	engine = await createNodeEngine();
	maia = await createNodeMaia();
});
afterAll(() => {
	engine.dispose();
	maia.dispose();
});

async function moves(personality: Personality, positions: readonly Fen[], seeds: number) {
	const style = styleFor(RATING, personality);
	const out: { fen: Fen; uci: Uci }[] = [];
	for (const [p, fen] of positions.entries()) {
		for (let s = 0; s < seeds; s++) {
			const { uci } = await chooseWithStyle(
				{
					bot: BOTS[0]!,
					fen,
					history: PAST_THE_BOOK,
					engine,
					maia: current,
					random: mulberry32(100 * p + s),
					clockMs: null
				},
				style
			);
			out.push({ fen, uci });
		}
	}
	return out;
}

async function rate(
	personality: Personality,
	positions: readonly Fen[],
	seeds: number,
	trait: (f: MoveFeatures) => boolean
) {
	const played = await moves(personality, positions, seeds);
	return played.filter(({ fen, uci }) => trait(featuresOf(fen, uci))).length / played.length;
}

async function isTrap(fen: Fen, uci: Uci): Promise<boolean> {
	const result = await engine.search({
		fen,
		limit: { kind: 'nodes', nodes: 10_000 },
		searchMoves: [uci]
	});
	const line = result.lines[0]!;
	if (line.score.kind === 'mate') return false;
	const value = valueFor(line.score, turnOf(fen));
	return (await trapGain(engine, fen, uci, value, line.pv[1])) >= TRAP_GAIN;
}

/** The share of games from the start, the bot playing both sides, still in the book after `plies`. */
async function bookShare(personality: Personality, plies: number, games: number) {
	const book = await loadOpeningBook();
	const style = styleFor(RATING, personality);
	let deep = 0;
	for (let g = 0; g < games; g++) {
		const random = mulberry32(g);
		const history: Uci[] = [];
		let fen = START_FEN;
		let inBook = true;
		while (inBook && history.length < plies) {
			const { uci } = await chooseWithStyle(
				{ bot: BOTS[0]!, fen, history, engine, maia: current, random, clockMs: null },
				style
			);
			history.push(uci);
			fen = play(fen, uci);
			inBook = book.isBook(fen);
		}
		if (inBook) deep++;
	}
	return deep / games;
}

describe.each([
	{ mode: 'with Maia', human: true },
	{ mode: 'from the engine', human: false }
])('personalities at one rating, $mode', ({ human }) => {
	beforeAll(() => {
		current = human ? maia : undefined;
		return engine.newGame();
	});

	it(
		'sends the attacker at the king more than the grinder or the defender',
		{ timeout: 60_000 },
		async () => {
			const positions = [...SUITE.balanced, ...SUITE.sacrifices];
			const king = (f: MoveFeatures) => f.kingZone;
			const attacker = await rate('attacker', positions, 2, king);
			expect(attacker).toBeGreaterThan((await rate('grinder', positions, 2, king)) + 0.08);
			expect(attacker).toBeGreaterThan((await rate('defender', positions, 2, king)) + 0.08);
		}
	);

	it('trades more as a defender or grinder than as an attacker', { timeout: 60_000 }, async () => {
		const trade = (f: MoveFeatures) => f.trade;
		const attacker = await rate('attacker', SUITE.trades, 3, trade);
		expect(await rate('defender', SUITE.trades, 3, trade)).toBeGreaterThan(attacker + 0.05);
		expect(await rate('grinder', SUITE.trades, 3, trade)).toBeGreaterThan(attacker + 0.05);
	});

	it('sacrifices as an attacker and not as a materialist', { timeout: 60_000 }, async () => {
		const sacrifice = (f: MoveFeatures) => f.sacrifice;
		const attacker = await rate('attacker', SUITE.sacrifices, 3, sacrifice);
		const materialist = await rate('materialist', SUITE.sacrifices, 3, sacrifice);
		expect(attacker).toBeGreaterThan(materialist + 0.08);
		expect(materialist).toBeLessThanOrEqual(0.1);
	});

	it('plays odd moves as a wildcard', { timeout: 60_000 }, async () => {
		const odd = (f: MoveFeatures) => f.odd;
		const wildcard = await rate('wildcard', SUITE.balanced, 2, odd);
		expect(wildcard).toBeGreaterThan((await rate('bookworm', SUITE.balanced, 2, odd)) + 0.08);
	});

	it('threatens loose pieces as a tactician', { timeout: 60_000 }, async () => {
		const threat = (f: MoveFeatures) => f.threat;
		const tactician = await rate('tactician', SUITE.balanced, 2, threat);
		expect(tactician).toBeGreaterThan((await rate('grinder', SUITE.balanced, 2, threat)) + 0.05);
	});

	// From the engine a trickster swindles hardest once lost. With Maia, whose likeliest moves
	// in a lost position seldom include a trap, its traps show over every kind of position.
	it('sets traps as a trickster', { timeout: 180_000 }, async () => {
		const positions = human ? [...SUITE.lost, ...SUITE.balanced] : SUITE.lost;
		const traps = async (personality: Personality) => {
			let n = 0;
			for (const { fen, uci } of await moves(personality, positions, 3))
				if (await isTrap(fen, uci)) n++;
			return n;
		};
		expect(await traps('trickster')).toBeGreaterThan((await traps('defender')) + 1);
	});

	it(
		'offers the king’s gambit pawn as a gambiteer and not as a materialist',
		{ timeout: 60_000 },
		async () => {
			const history = ['e2e4', 'e7e5'] as Uci[];
			const fen = replay(START_FEN, history).at(-1)!;
			const offers = async (personality: Personality) => {
				const style = styleFor(RATING, personality);
				let n = 0;
				for (let seed = 0; seed < 40; seed++) {
					const { uci } = await chooseWithStyle(
						{
							bot: BOTS[0]!,
							fen,
							history,
							positions: replay(START_FEN, history),
							engine,
							maia: current,
							random: mulberry32(seed),
							clockMs: null
						},
						style
					);
					if (featuresOf(fen, uci).net === -1) n++;
				}
				return n;
			};
			expect(await offers('gambiteer')).toBeGreaterThan(15);
			expect(await offers('materialist')).toBeLessThan(5);
		}
	);

	it('keeps to the book longer as a bookworm than as a wildcard', { timeout: 60_000 }, async () => {
		expect(await bookShare('bookworm', 16, 12)).toBeGreaterThan(
			(await bookShare('wildcard', 16, 12)) + 0.2
		);
	});
});
