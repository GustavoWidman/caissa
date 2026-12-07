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

/**
 * An engine that runs its calls one at a time in call order, as a real one does, and logs what
 * reaches it. A review-depth search waits for `next` to finish it; any other search, and a
 * stopped one, ends at once.
 */
function heldEngine() {
	const requests: SearchRequest[] = [];
	const log: string[] = [];
	let running = 0;
	let overlapped = false;
	let finish: (() => void) | undefined;
	let tail: Promise<unknown> = Promise.resolve();
	const serially = <T>(task: () => Promise<T>): Promise<T> => {
		const run = tail.then(async () => {
			overlapped ||= ++running > 1;
			try {
				return await task();
			} finally {
				running--;
			}
		});
		tail = run.catch(() => undefined);
		return run;
	};
	const engine: Engine = {
		search: (request, { signal } = {}) =>
			serially(
				() =>
					new Promise<Evaluation>((resolve) => {
						const review = request.limit.kind === 'depth';
						if (review) requests.push(request);
						log.push(`${review ? 'review' : 'search'} ${request.fen}`);
						const score = { kind: 'cp', cp: 0 } as const;
						const done = (depth: number) => resolve({ fen: request.fen, depth, score, lines: [] });
						if (!review) return done(10);
						finish = () => done(18);
						signal?.addEventListener('abort', () => (log.push('stop'), done(7)), { once: true });
					})
			),
		newGame: () => serially(async () => void log.push('clear')),
		dispose: () => undefined
	};
	const next = async () => {
		finish?.();
		finish = undefined;
		await settle();
	};
	return { engine, requests, log, next, overlapped: () => overlapped };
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
		const ahead = reviewAhead({ store, gameId: ID, engine: async () => engine });

		ahead.update(FENS.slice(0, 2), false);
		await settle();
		expect(requests).toEqual([]);

		ahead.update(FENS.slice(0, 2), true);
		await settle();
		expect(requests[0]).toMatchObject({
			fen: FENS[0],
			limit: { kind: 'depth', depth: 18, nodes: REVIEW_NODES }
		});
		// The bot searches: the search under way stops short, and counts for nothing.
		ahead.update(FENS.slice(0, 3), false);
		await settle();
		expect(fensOf(requests)).toEqual([FENS[0]]);

		ahead.update(FENS.slice(0, 3), true);
		await settle();
		await next();
		await next();
		await next();
		expect(fensOf(requests)).toEqual([FENS[0], ...FENS.slice(0, 3)]);
		ahead.dispose();
		await settle();
		expect(stored()?.evals.map((e) => e?.fen)).toEqual(FENS.slice(0, 3));
		expect(stored()?.evals.map((e) => e?.depth)).toEqual([18, 18, 18]);
	});

	it('hands the engine to the bot behind one stop and a hash clear, never two searches at once', async () => {
		const { engine, log, next, overlapped } = heldEngine();
		const { store } = memoryStore();
		const ahead = reviewAhead({ store, gameId: ID, engine: async () => engine });

		ahead.update(FENS.slice(0, 2), true);
		await settle();
		await next();
		expect(log).toEqual([`review ${FENS[0]}`, `review ${FENS[1]}`]);

		// The player moves and the bot searches, while the review is deep in a position.
		ahead.update(FENS.slice(0, 3), false);
		const bot = await engine.search({ fen: FENS[2]!, limit: { kind: 'nodes', nodes: 20_000 } });
		expect(bot.fen).toBe(FENS[2]);
		expect(log.slice(2)).toEqual(['stop', 'clear', `search ${FENS[2]}`]);

		// Once every position is searched, the review clears what it left behind.
		ahead.update(FENS.slice(0, 3), true);
		await settle();
		await next();
		await next();
		expect(log.slice(5)).toEqual([`review ${FENS[1]}`, `review ${FENS[2]}`, 'clear']);
		expect(overlapped()).toBe(false);
		ahead.dispose();
	});

	it('searches nothing until the game has an engine to lend', async () => {
		const { engine, requests } = heldEngine();
		const { store } = memoryStore();
		let lent: Engine | undefined;
		const ahead = reviewAhead({
			store,
			gameId: ID,
			engine: () => (lent ? Promise.resolve(lent) : undefined)
		});

		ahead.update(FENS.slice(0, 1), true);
		await settle();
		expect(requests).toEqual([]);
		lent = engine;
		ahead.update(FENS.slice(0, 3), true);
		await settle();
		expect(fensOf(requests)).toEqual([FENS[0]]);
		ahead.dispose();
	});

	it('skips the positions stored already, and drops a result of a position taken back', async () => {
		const { engine, requests, next } = heldEngine();
		const first = { fen: FENS[0]!, depth: 18, score: { kind: 'cp', cp: 0 } as const, lines: [] };
		const { store, stored } = memoryStore(mergeAnalysis(undefined, ID, FENS, [first]));
		const ahead = reviewAhead({ store, gameId: ID, engine: async () => engine });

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
