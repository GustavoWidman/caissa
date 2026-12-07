import { describe, expect, it } from 'vitest';
import { START_FEN, replay } from '#lib/chess/position.ts';
import type { Evaluation, Uci } from '#lib/chess/types.ts';
import type { EnginePool, SearchRequest } from '#lib/engine/index.ts';
import { REVIEW_LINES, REVIEW_NODES, analyseGame, type Progress } from './runner.ts';

const MOVES = 'e2e4 e7e5 g1f3 b8c6'.split(' ') as Uci[];

function fakePool(delay = 1) {
	const requests: SearchRequest[] = [];
	const pool: Pick<EnginePool, 'search'> = {
		async search(request, options) {
			requests.push(request);
			await new Promise((resolve) => setTimeout(resolve, delay));
			options?.signal?.throwIfAborted();
			const depth = request.limit.kind === 'depth' ? request.limit.depth : 0;
			const score = { kind: 'cp', cp: depth } as const;
			return { fen: request.fen, depth, score, lines: [{ score, pv: [], depth }] };
		}
	};
	return { pool, requests };
}

describe('analyseGame', () => {
	it('fills every position quickly first, then refines each to full depth', async () => {
		const { pool, requests } = fakePool();
		const seen: Progress[] = [];
		const evals = await analyseGame({
			pool,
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
		// The full-depth searches stop short at the node cap, the quick ones need none.
		expect(requests[0]!.limit).toEqual({ kind: 'depth', depth: 10 });
		expect(requests.at(-1)!.limit).toEqual({ kind: 'depth', depth: 18, nodes: REVIEW_NODES });

		const firstFull = seen.findIndex((p) => p.evals.length === MOVES.length + 1);
		expect(seen[firstFull]!.done).toBe(0);
		expect(seen.at(-1)).toMatchObject({ done: 5, total: 5 });
		expect(seen.at(-1)!.evals.every((e: Evaluation) => e.depth === 18)).toBe(true);
	});

	it('searches only the positions without a full-depth evaluation in hand', async () => {
		const { pool, requests } = fakePool();
		const fens = replay(START_FEN, MOVES);
		const known = fens.map((fen, i) =>
			i % 2 === 0 ? { fen, depth: 18, score: { kind: 'cp', cp: 0 } as const, lines: [] } : null
		);
		const seen: Progress[] = [];
		const evals = await analyseGame({
			pool,
			startFen: START_FEN,
			moves: MOVES,
			depth: 18,
			known,
			onProgress: (p) => seen.push(p)
		});

		expect(requests.map((r) => r.fen)).toEqual([fens[1], fens[3], fens[1], fens[3]]);
		expect(evals.map((e) => e.fen)).toEqual(fens);
		expect(evals.filter((e, i) => e === known[i])).toHaveLength(3);
		expect(seen[0]).toMatchObject({ done: 3, total: 5 });
		expect(seen.at(-1)!.deep.every((e) => e !== null)).toBe(true);
	});

	it('rejects with the abort reason when cancelled', async () => {
		const { pool } = fakePool(5);
		const controller = new AbortController();
		const run = analyseGame({
			pool,
			startFen: START_FEN,
			moves: MOVES,
			depth: 18,
			signal: controller.signal
		});
		controller.abort(new Error('left the page'));
		await expect(run).rejects.toThrow('left the page');
	});
});
