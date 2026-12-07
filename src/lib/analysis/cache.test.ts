import { afterEach, describe, expect, it, vi } from 'vitest';
import { START_FEN, replay } from '#lib/chess/position.ts';
import type { Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import type { GameAnalysis, GameId, Store } from '#lib/store/index.ts';
import { analysisSaver, covers, mergeAnalysis, storedEvals } from './cache.ts';
import { ENGINE_BUILD } from './runner.ts';

const MOVES = 'e2e4 e7e5 g1f3 b8c6'.split(' ') as Uci[];
const FENS = replay(START_FEN, MOVES);
const ID = 'g' as GameId;

const evaluation = (fen: Fen, depth = 18, cp = 0): Evaluation => ({
	fen,
	depth,
	score: { kind: 'cp', cp },
	lines: []
});

const analysis = (
	evals: readonly (Evaluation | null)[],
	engine = ENGINE_BUILD,
	depth = 18
): GameAnalysis => ({ gameId: ID, engine, depth, evals });

describe('covers', () => {
	const game = { moves: MOVES };
	const whole = FENS.map((fen) => evaluation(fen));

	it('accepts an analysis of the whole game at this depth or deeper', () => {
		expect(covers(analysis(whole), game, 18)).toBe(true);
		expect(covers(analysis(whole, ENGINE_BUILD, 20), game, 18)).toBe(true);
	});

	it('refuses a shallower pass, another engine, a game that has moved on, or a gap', () => {
		expect(covers(undefined, game, 18)).toBe(false);
		expect(covers(analysis(whole, ENGINE_BUILD, 16), game, 18)).toBe(false);
		expect(covers(analysis(whole, 'stockfish-18'), game, 18)).toBe(false);
		expect(covers(analysis(whole.slice(0, 3)), game, 18)).toBe(false);
		expect(covers(analysis([...whole.slice(0, 2), null, ...whole.slice(3)]), game, 18)).toBe(false);
	});
});

describe('storedEvals', () => {
	it('keeps each entry of the position at its index, and nothing from another engine', () => {
		const taken = replay(START_FEN, ['e2e4', 'e7e5', 'd2d4'] as Uci[]);
		const stored = analysis(taken.map((fen) => evaluation(fen)));
		expect(storedEvals(stored, FENS).map((e) => e?.fen ?? null)).toEqual([
			FENS[0],
			FENS[1],
			FENS[2],
			null,
			null
		]);
		expect(
			storedEvals(
				analysis(
					FENS.map((fen) => evaluation(fen)),
					'stockfish-18'
				),
				FENS
			)
		).toEqual(FENS.map(() => null));
	});
});

describe('mergeAnalysis', () => {
	it('fills the gaps, keeps the stored entry on a tie and the deeper one otherwise', () => {
		const stored = analysis([evaluation(FENS[0]!, 18, 1), null, evaluation(FENS[2]!, 18, 1)]);
		const found = [
			evaluation(FENS[0]!, 18, 2),
			evaluation(FENS[1]!, 18, 2),
			evaluation(FENS[2]!, 0, 2),
			null,
			evaluation(FENS[4]!, 19, 2)
		];
		const merged = mergeAnalysis(stored, ID, FENS, found);
		expect(merged.evals.map((e) => (e?.score.kind === 'cp' ? e.score.cp : null))).toEqual([
			1,
			2,
			1,
			null,
			2
		]);
		expect(merged).toMatchObject({ gameId: ID, engine: ENGINE_BUILD, depth: 18 });
	});

	it('comes to the same record however often it runs', () => {
		const found = [evaluation(FENS[0]!), null, evaluation(FENS[2]!), null, null];
		const once = mergeAnalysis(undefined, ID, FENS, found);
		expect(mergeAnalysis(once, ID, FENS, found)).toEqual(once);
		expect(mergeAnalysis(once, ID, FENS, [])).toEqual(once);
	});

	it('drops entries of positions the game no longer has, and replaces another engine’s pass', () => {
		const taken = replay(START_FEN, ['e2e4', 'e7e5', 'd2d4'] as Uci[]);
		const stale = analysis(taken.map((fen) => evaluation(fen)));
		expect(mergeAnalysis(stale, ID, FENS, []).evals.filter(Boolean)).toHaveLength(3);
		const other = analysis(
			FENS.map((fen) => evaluation(fen)),
			'stockfish-18'
		);
		expect(mergeAnalysis(other, ID, FENS, []).evals).toEqual(FENS.map(() => null));
	});
});

describe('analysisSaver', () => {
	afterEach(() => vi.useRealTimers());

	function memoryStore() {
		let stored: GameAnalysis | undefined;
		const writes: GameAnalysis[] = [];
		const store = {
			analyses: {
				get: async () => stored,
				update: async (_: GameId, change: (s: GameAnalysis | undefined) => GameAnalysis) => {
					stored = change(stored);
					writes.push(stored);
				}
			}
		} as unknown as Store;
		return { store, writes, stored: () => stored };
	}

	it('writes about once a second while results land, and the rest on flush', async () => {
		vi.useFakeTimers();
		const { store, writes, stored } = memoryStore();
		const saver = analysisSaver(store, ID);
		const found: (Evaluation | null)[] = FENS.map(() => null);
		for (let i = 0; i < FENS.length; i++) {
			found[i] = evaluation(FENS[i]!);
			saver.save(FENS, [...found]);
			await vi.advanceTimersByTimeAsync(500);
		}
		expect(writes).toHaveLength(2);
		await saver.flush();
		expect(writes).toHaveLength(3);
		expect(covers(stored(), { moves: MOVES }, 18)).toBe(true);
		await saver.flush();
		expect(writes).toHaveLength(3);
	});
});
