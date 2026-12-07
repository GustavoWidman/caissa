import { describe, expect, it } from 'vitest';
import { START_FEN, replay } from '#lib/chess/position.ts';
import type { Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import type { Engine, SearchRequest } from '#lib/engine/index.ts';
import type { GameAnalysis, GameId, Store } from '#lib/store/index.ts';
import { reviewAhead } from './ahead.ts';
import { mergeAnalysis } from './cache.ts';
import { REVIEW_NODES } from './runner.ts';

const ID = 'g' as GameId;
const FENS = replay(START_FEN, 'e2e4 e7e5 g1f3 b8c6'.split(' ') as Uci[]);

/** An engine whose searches each wait for `next` to finish them. */
function heldEngine() {
	const requests: SearchRequest[] = [];
	let finish: (() => void) | undefined;
	const engine: Engine = {
		search: (request, { signal } = {}) =>
			new Promise<Evaluation>((resolve, reject) => {
				requests.push(request);
				const score = { kind: 'cp', cp: 0 } as const;
				finish = () => resolve({ fen: request.fen, depth: 18, score, lines: [] });
				signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
			}),
		newGame: async () => undefined,
		dispose: () => undefined
	};
	const next = async () => {
		finish?.();
		finish = undefined;
		await new Promise((resolve) => setTimeout(resolve, 0));
	};
	return { engine, requests, next };
}

function memoryStore(initial?: GameAnalysis) {
	let stored = initial;
	const store = {
		analyses: {
			get: async () => stored,
			update: async (_: GameId, change: (s: GameAnalysis | undefined) => GameAnalysis) => {
				stored = change(stored);
			}
		}
	} as unknown as Store;
	return { store, stored: () => stored };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const fensOf = (requests: readonly SearchRequest[]) => requests.map((r) => r.fen);

describe('reviewAhead', () => {
	it('searches the positions in order at review depth, and only while the player thinks', async () => {
		const { engine, requests, next } = heldEngine();
		const { store, stored } = memoryStore();
		const ahead = reviewAhead({ store, gameId: ID, startEngine: async () => engine });

		ahead.update(FENS.slice(0, 2), false);
		await settle();
		expect(requests).toEqual([]);

		ahead.update(FENS.slice(0, 2), true);
		await settle();
		expect(requests[0]).toMatchObject({
			fen: FENS[0],
			limit: { kind: 'depth', depth: 18, nodes: REVIEW_NODES }
		});
		// The bot searches: the search under way runs to its end, and no other starts.
		ahead.update(FENS.slice(0, 3), false);
		await next();
		expect(fensOf(requests)).toEqual([FENS[0]]);

		ahead.update(FENS.slice(0, 3), true);
		await settle();
		await next();
		await next();
		expect(fensOf(requests)).toEqual(FENS.slice(0, 3));
		ahead.dispose();
		await settle();
		expect(stored()?.evals.map((e) => e?.fen)).toEqual(FENS.slice(0, 3));
	});

	it('skips the positions stored already, and drops a result of a position taken back', async () => {
		const { engine, requests, next } = heldEngine();
		const first = { fen: FENS[0]!, depth: 18, score: { kind: 'cp', cp: 0 } as const, lines: [] };
		const { store, stored } = memoryStore(mergeAnalysis(undefined, ID, FENS, [first]));
		const ahead = reviewAhead({ store, gameId: ID, startEngine: async () => engine });

		ahead.update(FENS.slice(0, 3), true);
		await settle();
		expect(fensOf(requests)).toEqual([FENS[1]]);
		await next();
		expect(fensOf(requests)).toEqual([FENS[1], FENS[2]]);
		// The move to FENS[2] is taken back and another played: its search no longer counts.
		const other = replay(START_FEN, ['e2e4', 'c7c5'] as Uci[]);
		ahead.update(other, true);
		await next();
		expect(fensOf(requests)).toEqual([FENS[1], FENS[2], other[2] as Fen]);
		await next();
		ahead.dispose();
		await settle();
		expect(stored()?.evals.map((e) => e?.fen)).toEqual(other);
	});
});
