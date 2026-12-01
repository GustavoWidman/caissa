import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { START_FEN, legalMoves, parseFenText, play, turnOf } from '#lib/chess/position.ts';
import type { Color, Fen, Score } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import { BOTS, botById, chooseMove, type Bot } from './index.ts';
import { STYLES } from './styles.ts';

const fen = (text: string) => parseFenText(text)!;

const POSITIONS: Fen[] = [
	START_FEN,
	fen('r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP1B1PPP/R2QKB1R w KQ - 0 9'),
	fen('r2q1rk1/1b2bppp/p2ppn2/1p6/3NP3/1BN1B3/PPP1QPPP/R4RK1 b - - 0 12'),
	fen('2r3k1/pp3ppp/4p3/3n4/3P4/P4N2/1P3PPP/2R3K1 w - - 0 25'),
	fen('8/5k2/8/3K4/8/8/6P1/8 w - - 0 60')
];

/** Mulberry32: well spread from the first draw, even for small seeds. */
function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Expected points for `side`: 1 a win, 0 a loss, from the logistic lichess uses for cp. */
function pointsFor(score: Score, side: Color): number {
	if (score.kind === 'mate') return score.winner === side ? 1 : 0;
	const cp = side === 'white' ? score.cp : -score.cp;
	return 1 / (1 + Math.exp(-0.00368208 * cp));
}

let engine: Engine;
beforeAll(async () => {
	engine = await createNodeEngine();
});
afterAll(() => engine.dispose());

const choose = (bot: Bot, position: Fen, seed: number, clockMs: number | null = 10_000) =>
	chooseMove({ bot, fen: position, history: [], engine, random: seeded(seed), clockMs });

describe('chooseMove', () => {
	it('gives every bot a style', () => {
		expect(BOTS.filter((bot) => !STYLES[bot.id])).toEqual([]);
	});

	it('returns a legal move for every bot in every position', { timeout: 60_000 }, async () => {
		for (const bot of BOTS) {
			for (const position of POSITIONS) {
				const move = await choose(bot, position, 7);
				expect(legalMoves(position), `${bot.id} in ${position}`).toContain(move.uci);
				expect(move.delayMs).toBeGreaterThan(0);
				expect(move.delayMs).toBeLessThanOrEqual(5000);
			}
		}
	});

	it('repeats its choice for the same seed', { timeout: 20_000 }, async () => {
		const bot = botById('marisol')!;
		const position = POSITIONS[2]!;
		const moves = [];
		for (const seed of [3, 3, 3]) {
			await engine.newGame();
			moves.push((await choose(bot, position, seed)).uci);
		}
		expect(new Set(moves).size).toBe(1);
	});

	it('plays forced moves and book moves quickly', { timeout: 20_000 }, async () => {
		const bot = botById('theo')!;
		const forced = fen('R6k/6p1/8/8/8/8/8/K7 b - - 0 1');
		expect(legalMoves(forced)).toHaveLength(1);
		expect((await choose(bot, forced, 1, null)).delayMs).toBeLessThan(600);
		const opening = await choose(bot, START_FEN, 1, null);
		expect(opening.delayMs).toBeLessThan(1400);
		expect(['e2e4', 'd2d4', 'c2c4', 'g1f3', 'e2e3', 'g2g3']).toContain(opening.uci);
	});

	it(
		'loses far more expected points with the weakest bot than with a 2000 bot',
		{ timeout: 120_000 },
		async () => {
			const middlegames = POSITIONS.slice(1, 4);
			const loss = async (bot: Bot) => {
				const losses: number[] = [];
				for (const position of middlegames) {
					const side = turnOf(position);
					const reference = await engine.search({
						fen: position,
						limit: { kind: 'depth', depth: 10 },
						multiPv: 256
					});
					const best = pointsFor(reference.score, side);
					const pointsAfter = new Map(
						reference.lines.map((line) => [line.pv[0], pointsFor(line.score, side)])
					);
					for (let seed = 1; seed <= 16; seed++) {
						const { uci } = await choose(bot, position, seed);
						const after =
							pointsAfter.get(uci) ??
							pointsFor(
								(
									await engine.search({
										fen: play(position, uci),
										limit: { kind: 'depth', depth: 9 }
									})
								).score,
								side
							);
						losses.push(Math.max(0, best - after));
					}
				}
				return losses.reduce((a, b) => a + b, 0) / losses.length;
			};
			const weakest = await loss(BOTS[0]!);
			const strong = await loss(botById('wen')!);
			expect(BOTS[0]!.rating).toBeLessThan(500);
			expect(weakest).toBeGreaterThan(0.08);
			expect(weakest).toBeGreaterThan(4 * strong);
		}
	);
});
