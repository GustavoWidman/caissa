import { describe, expect, it } from 'vitest';
import { START_FEN, replay } from '#lib/chess/position.ts';
import type { Evaluation, Uci } from '#lib/chess/types.ts';
import type { EnginePool, SearchRequest } from '#lib/engine/index.ts';
import type { GameAnalysis, GameId } from '#lib/store/index.ts';
import { ENGINE_BUILD, REVIEW_LINES, analyseGame, covers, type Progress } from './runner.ts';

const MOVES = 'e2e4 e7e5 g1f3 b8c6'.split(' ') as Uci[];

/**
 * Answers each search after `delay` ms, scoring the position by the depth asked. A search of
 * `hangOn` never answers, as a hung engine, until the pool is disposed.
 */
function fakePool(delay = 1, hangOn?: string) {
	const requests: SearchRequest[] = [];
	let disposed = () => {};
	const gone = new Promise<never>((_, reject) => (disposed = () => reject(new Error('disposed'))));
	gone.catch(() => {});
	const pool: Pick<EnginePool, 'search' | 'dispose'> = {
		async search(request, options) {
			requests.push(request);
			if (request.fen === hangOn) return gone;
			await new Promise((resolve) => setTimeout(resolve, delay));
			options?.signal?.throwIfAborted();
			const depth = request.limit.kind === 'depth' ? request.limit.depth : 0;
			const score = { kind: 'cp', cp: depth } as const;
			return { fen: request.fen, depth, score, lines: [{ score, pv: [], depth }] };
		},
		dispose: () => disposed()
	};
	return { pool, requests };
}

describe('analyseGame', () => {
	it('fills every position quickly first, then refines each to full depth', async () => {
		const { pool, requests } = fakePool();
		const seen: Progress[] = [];
		const evals = await analyseGame({
			openPool: async () => pool,
			startFen: START_FEN,
			moves: MOVES,
			depth: 18,
			onProgress: (p) => seen.push(p)
		});

		expect(evals.map((e) => e.fen)).toEqual(replay(START_FEN, MOVES));
		expect(evals.every((e) => e.depth === 18)).toBe(true);
		expect(requests.every((r) => r.multiPv === REVIEW_LINES)).toBe(true);
		const depths = requests.map((r) => (r.limit.kind === 'depth' ? r.limit.depth : 0));
		expect(depths).toEqual([10, 10, 10, 10, 10, 18, 18, 18, 18, 18]);

		const firstFull = seen.findIndex((p) => p.evals.length === MOVES.length + 1);
		expect(seen[firstFull]!.done).toBe(0);
		expect(seen.at(-1)).toMatchObject({ done: 5, total: 5 });
		expect(seen.at(-1)!.evals.every((e: Evaluation) => e.depth === 18)).toBe(true);
	});

	it('rejects with the abort reason when cancelled', async () => {
		const { pool } = fakePool(5);
		const controller = new AbortController();
		const run = analyseGame({
			openPool: async () => pool,
			startFen: START_FEN,
			moves: MOVES,
			depth: 18,
			signal: controller.signal
		});
		controller.abort(new Error('left the page'));
		await expect(run).rejects.toThrow('left the page');
	});

	it('replaces a pool whose engine stops answering and finishes the game', async () => {
		const stuck = replay(START_FEN, MOVES)[3]!;
		const pools = [fakePool(1, stuck), fakePool()];
		let opened = 0;
		const evals = await analyseGame({
			openPool: async () => pools[opened++]!.pool,
			startFen: START_FEN,
			moves: MOVES,
			depth: 18,
			stallMs: 50
		});
		expect(opened).toBe(2);
		expect(evals.map((e) => e.depth)).toEqual([18, 18, 18, 18, 18]);
		expect(pools[1]!.requests.map((r) => r.fen)).toContain(stuck);
	});
});

describe('covers', () => {
	const analysis = (engine: string, depth: number, positions: number): GameAnalysis => ({
		gameId: 'g' as GameId,
		engine,
		depth,
		evals: Array.from({ length: positions }, () => ({
			fen: START_FEN,
			depth,
			score: { kind: 'cp', cp: 0 },
			lines: []
		}))
	});
	const game = { moves: MOVES };

	it('accepts an analysis of the whole game at this depth or deeper', () => {
		expect(covers(analysis(ENGINE_BUILD, 18, 5), game, 18)).toBe(true);
		expect(covers(analysis(ENGINE_BUILD, 20, 5), game, 18)).toBe(true);
	});

	it('refuses a shallower pass, another engine or a game that has moved on', () => {
		expect(covers(undefined, game, 18)).toBe(false);
		expect(covers(analysis(ENGINE_BUILD, 16, 5), game, 18)).toBe(false);
		expect(covers(analysis('stockfish-18', 18, 5), game, 18)).toBe(false);
		expect(covers(analysis(ENGINE_BUILD, 18, 3), game, 18)).toBe(false);
	});
});
