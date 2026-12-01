import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseFenText } from '#lib/chess/position.ts';
import type { Evaluation, Fen } from '#lib/chess/types.ts';
import { createAnalyser } from './analyser.ts';
import type { Engine } from './index.ts';
import { createNodeEngine } from './node.ts';
import { poolOf } from './pool.ts';

const fen = (text: string) => parseFenText(text)!;

// Scholar's mate pattern: Qxf7#.
const MATE_IN_ONE = fen('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
// Black to move: Rxd1+ Nxd1 Rxd1#, a back-rank mate in two.
const MATE_IN_TWO = fen('3r2k1/3r1ppp/8/8/8/8/1N3PPP/3R2K1 b - - 0 1');
const MIDDLEGAME = fen('r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP1B1PPP/R2QKB1R w KQ - 0 9');

let engine: Engine;
beforeAll(async () => {
	engine = await createNodeEngine();
});
afterAll(() => engine.dispose());

describe('node engine', () => {
	it('finds mate in one', async () => {
		const result = await engine.search({ fen: MATE_IN_ONE, limit: { kind: 'depth', depth: 6 } });
		expect(result.lines[0]?.pv[0]).toBe('f3f7');
		expect(result.score).toEqual({ kind: 'mate', winner: 'white', moves: 1 });
	});

	it('finds mate in two for Black, scored from White’s view', async () => {
		const result = await engine.search({ fen: MATE_IN_TWO, limit: { kind: 'depth', depth: 8 } });
		expect(result.lines[0]?.pv[0]).toBe('d7d1');
		expect(result.score).toEqual({ kind: 'mate', winner: 'black', moves: 2 });
	});

	it('resolves checkmate and stalemate without searching', async () => {
		const mated = fen('r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4');
		const stalemate = fen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
		const limit = { kind: 'depth', depth: 10 } as const;
		expect(await engine.search({ fen: mated, limit })).toEqual({
			fen: mated,
			depth: 0,
			score: { kind: 'mate', winner: 'white', moves: 0 },
			lines: []
		});
		expect((await engine.search({ fen: stalemate, limit })).score).toEqual({ kind: 'cp', cp: 0 });
	});

	it('returns several lines, best first, capped by the legal moves', async () => {
		const result = await engine.search({
			fen: MIDDLEGAME,
			limit: { kind: 'nodes', nodes: 20_000 },
			multiPv: 3
		});
		expect(result.lines).toHaveLength(3);
		const onlyKing = fen('7k/8/8/8/8/8/8/K7 w - - 0 1');
		const king = await engine.search({
			fen: onlyKing,
			limit: { kind: 'depth', depth: 4 },
			multiPv: 10
		});
		expect(king.lines).toHaveLength(3);
	});

	it('stops an infinite search on abort with the deepest result so far, streaming updates', async () => {
		const controller = new AbortController();
		const updates: Evaluation[] = [];
		const search = engine.search(
			{ fen: MIDDLEGAME, limit: { kind: 'infinite' } },
			{
				signal: controller.signal,
				onUpdate: (update) => {
					updates.push(update);
					if (update.depth >= 10) controller.abort();
				}
			}
		);
		const result = await search;
		expect(result.depth).toBeGreaterThanOrEqual(10);
		expect(updates.length).toBeGreaterThan(5);
		expect(updates.map((u) => u.depth)).toEqual(
			[...updates.map((u) => u.depth)].sort((a, b) => a - b)
		);
	});

	it('runs calls in order and rejects a search aborted before it starts', async () => {
		const controller = new AbortController();
		const first = engine.search({ fen: MIDDLEGAME, limit: { kind: 'depth', depth: 10 } });
		const second = engine.search(
			{ fen: MATE_IN_ONE, limit: { kind: 'depth', depth: 10 } },
			{ signal: controller.signal }
		);
		controller.abort();
		await expect(second).rejects.toThrow();
		expect((await first).depth).toBe(10);
	});
});

describe('analyser', () => {
	it('serves repeated requests from the cache and cancels a superseded position', async () => {
		let searches = 0;
		const counting: Engine = {
			...engine,
			search: (request, options) => {
				searches++;
				return engine.search(request, options);
			}
		};
		const analyser = createAnalyser(counting);
		const deep = analyser.evaluate(MIDDLEGAME, { depth: 30 });
		await new Promise((resolve) => setTimeout(resolve, 100));
		const quick = await analyser.evaluate(MATE_IN_ONE, { depth: 8 });
		const cancelled = await deep;
		expect(cancelled.depth).toBeLessThan(30);
		expect(quick.lines[0]?.pv[0]).toBe('f3f7');

		const again = await analyser.evaluate(MATE_IN_ONE, { depth: 6 });
		expect(again.score).toEqual(quick.score);
		expect(searches).toBe(2);
		expect(analyser.cached(MATE_IN_ONE)?.depth).toBe(8);
	});
});

describe('pool', () => {
	it('spreads searches over its engines', async () => {
		const second = await createNodeEngine();
		const pool = poolOf([engine, second]);
		const positions: Fen[] = [MIDDLEGAME, MATE_IN_ONE, MATE_IN_TWO, MIDDLEGAME];
		const results = await Promise.all(
			positions.map((p) => pool.search({ fen: p, limit: { kind: 'depth', depth: 8 } }))
		);
		expect(results.map((r) => r.fen)).toEqual(positions);
		second.dispose();
	});
});
