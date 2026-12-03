import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import { fromPgn } from '#lib/chess/pgn.ts';
import {
	START_FEN,
	legalMoves,
	parseFenText,
	play,
	replay,
	sanOf,
	turnOf
} from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import type { Maia } from '#lib/maia/index.ts';
import { createNodeMaia } from '#lib/maia/node.ts';
import { mulberry32 } from '#lib/random.ts';
import { pointsFor } from '#lib/review/points.ts';
import { BOTS, botById, chooseMove, type Bot } from './index.ts';
import { STYLES, styleOf } from './styles.ts';

const fen = (text: string) => parseFenText(text)!;
const uci = (text: string) => text as Uci;

const POSITIONS: Fen[] = [
	START_FEN,
	fen('r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP1B1PPP/R2QKB1R w KQ - 0 9'),
	fen('r2q1rk1/1b2bppp/p2ppn2/1p6/3NP3/1BN1B3/PPP1QPPP/R4RK1 b - - 0 12'),
	fen('2r3k1/pp3ppp/4p3/3n4/3P4/P4N2/1P3PPP/2R3K1 w - - 0 25'),
	fen('8/5k2/8/3K4/8/8/6P1/8 w - - 0 60')
];

let engine: Engine;
let maia: Maia;
beforeAll(async () => {
	engine = await createNodeEngine();
	maia = await createNodeMaia();
});
afterAll(() => {
	engine.dispose();
	maia.dispose();
});

const choose = (bot: Bot, position: Fen, seed: number, clockMs: number | null = 10_000) =>
	chooseMove({ bot, fen: position, history: [], engine, random: mulberry32(seed), clockMs });

const ODD_FIRST_MOVES = new Set(['b4', 'g4', 'h4', 'a4', 'a3', 'h3', 'f3', 'Na3', 'Nh3']);

/** The bot's move in one position over many seeds, in SAN. */
async function sampleMoves(bot: Bot, position: Fen, history: Uci[], samples: number) {
	const sans: string[] = [];
	for (let seed = 1; seed <= samples; seed++) {
		const random = mulberry32(seed);
		const { uci } = await chooseMove({
			bot,
			fen: position,
			history,
			engine,
			random,
			clockMs: null
		});
		sans.push(sanOf(position, uci));
	}
	return sans;
}

describe('chooseMove', () => {
	it('gives every bot a style', () => {
		expect(BOTS.filter((bot) => !STYLES[bot.id])).toEqual([]);
	});

	it('returns a legal move for every bot in every position', { timeout: 60_000 }, async () => {
		for (const bot of BOTS) {
			for (const position of POSITIONS) {
				const move = await chooseMove({
					bot,
					fen: position,
					history: [],
					engine,
					maia,
					random: mulberry32(7),
					clockMs: 10_000
				});
				expect(legalMoves(position), `${bot.id} in ${position}`).toContain(move.uci);
				expect(move.delayMs).toBeGreaterThan(0);
				expect(move.delayMs).toBeLessThanOrEqual(5000);
			}
		}
	});

	it('plays from the engine when Maia fails', { timeout: 20_000 }, async () => {
		const bot = botById('bram')!;
		expect(styleOf(bot.id).maia).not.toBeNull();
		const broken: Maia = {
			predict: () => Promise.reject(new Error('maia failed: its worker did not start')),
			dispose: () => undefined
		};
		const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		try {
			const position = POSITIONS[2]!;
			const move = await chooseMove({
				bot,
				fen: position,
				history: [],
				engine,
				maia: broken,
				random: mulberry32(1),
				clockMs: null
			});
			expect(legalMoves(position)).toContain(move.uci);
			expect(logged).toHaveBeenCalledOnce();
		} finally {
			logged.mockRestore();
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

	it('opens with common first moves at every strength', { timeout: 60_000 }, async () => {
		for (const id of ['hana', 'juniper', 'wen']) {
			const firsts = await sampleMoves(botById(id)!, START_FEN, [], 500);
			const odd = firsts.filter((san) => ODD_FIRST_MOVES.has(san)).length;
			expect(odd / firsts.length, id).toBeLessThanOrEqual(0.02);
			expect(firsts.filter((san) => san === 'e4' || san === 'd4').length, id).toBeGreaterThan(300);
		}
	});

	it(
		'opens off the main road as a wildcard, but never with a true oddity',
		{ timeout: 60_000 },
		async () => {
			for (const id of ['pip', 'yuki']) {
				const firsts = await sampleMoves(botById(id)!, START_FEN, [], 300);
				const odd = firsts.filter((san) => ODD_FIRST_MOVES.has(san)).length;
				expect(odd / firsts.length, id).toBeLessThanOrEqual(0.02);
				expect(firsts.filter((san) => san === 'e4' || san === 'd4').length, id).toBeLessThan(150);
			}
		}
	);

	it('steers toward its repertoire', { timeout: 30_000 }, async () => {
		const history = [uci('e2e4'), uci('e7e5')];
		const fen = replay(START_FEN, history).at(-1)!;
		const count = async (id: string) =>
			(await sampleMoves(botById(id)!, fen, history, 200)).filter((san) => san === 'f4').length;
		expect(await count('felix')).toBeGreaterThan(3 * (await count('dante')));
	});

	it(
		'develops rather than wanders once a weak bot leaves the book',
		{ timeout: 60_000 },
		async () => {
			const history = [uci('e2e4'), uci('e7e5'), uci('g1f3'), uci('b8c6')];
			const fen = replay(START_FEN, history).at(-1)!;
			const moves = await sampleMoves(botById('pip')!, fen, history, 300);
			const aimless = moves.filter((san) => /^(?:[ah][3-4]|K|R[a-h][2-8])/.test(san)).length;
			expect(aimless / moves.length).toBeLessThan(0.1);
		}
	);

	it('keeps every repertoire line on the book', async () => {
		const book = await loadOpeningBook();
		for (const [id, style] of Object.entries(STYLES)) {
			for (const line of style.repertoire) {
				const parsed = fromPgn(line);
				expect(parsed.ok, `${id}: ${line}`).toBe(true);
				if (!parsed.ok) continue;
				const fens = replay(START_FEN, parsed.game.moves).slice(1);
				expect(
					fens.every((f) => book.isBook(f)),
					`${id}: ${line}`
				).toBe(true);
			}
		}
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
