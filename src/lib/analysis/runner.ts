import { replay } from '#lib/chess/position.ts';
import type { Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import type { EnginePool } from '#lib/engine/index.ts';
import type { GameAnalysis, GameRecord } from '#lib/store/index.ts';

/** Names the engine in cached analyses, so a new engine build re-analyses old games. */
export const ENGINE_BUILD = 'stockfish-19-lite';

/** Two lines per position: the judge needs the second-best move to call a move great. */
export const REVIEW_LINES = 2;

/**
 * Depth of a full review: the deepest that reviews a 40-move game in about 20 s. In desktop
 * Chromium on a pool of four engines, with other engines loading the machine, an 87-ply game
 * took 4.0 s at depth 14, 8.6 s at 16, 18.7 s at 18, 26.7 s at 19 and 40.1 s at 20
 * (`tests/review-depth.bench.ts`).
 */
export const REVIEW_DEPTH = 18;

/** Depth of the first pass, which fills every position quickly so a summary shows at once. */
export const QUICK_DEPTH = 10;

export interface Progress {
	/**
	 * The best evaluation so far of each position from the start, up to the first one that has
	 * none yet. Covers the whole game once the quick pass is done.
	 */
	readonly evals: readonly Evaluation[];
	/** Positions searched to full depth. */
	readonly done: number;
	readonly total: number;
}

/** Whether a cached analysis covers this game at least as deep as asked. */
export function covers(
	analysis: GameAnalysis | undefined,
	game: Pick<GameRecord, 'moves'>,
	depth: number
): analysis is GameAnalysis {
	return (
		analysis !== undefined &&
		analysis.engine === ENGINE_BUILD &&
		analysis.depth >= depth &&
		analysis.evals.length === game.moves.length + 1
	);
}

type Pool = Pick<EnginePool, 'search' | 'dispose'>;

/**
 * How long the pool may go without finishing a search before its engines count as hung. Each
 * swap doubles it, so a position that is merely slow still gets to finish.
 */
const STALL_MS = 30_000;

/**
 * Evaluates every position of a game with `REVIEW_LINES` lines. A shallow pass over the whole
 * game runs first, then the full-depth pass, both in move order across the pool. `onProgress`
 * fires as each position finishes. Resolves with one full-depth evaluation per position.
 *
 * An engine can stop answering mid-search, as the threaded build sometimes does in WebKit. When
 * no search finishes for a while, the pool is replaced and the unfinished searches run again.
 */
export async function analyseGame(args: {
	readonly openPool: () => Promise<Pool>;
	readonly startFen: Fen;
	readonly moves: readonly Uci[];
	readonly depth: number;
	readonly signal?: AbortSignal;
	readonly onProgress?: (progress: Progress) => void;
	readonly stallMs?: number;
}): Promise<Evaluation[]> {
	const { openPool, depth, signal, onProgress } = args;
	const fens = replay(args.startFen, args.moves);
	const quick: (Evaluation | undefined)[] = fens.map(() => undefined);
	const deep: (Evaluation | undefined)[] = fens.map(() => undefined);
	let done = 0;

	const report = () => {
		if (!onProgress) return;
		const evals: Evaluation[] = [];
		for (let i = 0; i < fens.length; i++) {
			const known = deep[i] ?? quick[i];
			if (!known) break;
			evals.push(known);
		}
		onProgress({ evals, done, total: fens.length });
	};

	let pool = await openPool();
	let generation = new AbortController();
	let swapping: Promise<void> | undefined;
	let outstanding = 0;
	let lastFinish = Date.now();
	let stallMs = args.stallMs ?? STALL_MS;

	const swap = async () => {
		generation.abort(new Error('engine stalled'));
		pool.dispose();
		pool = await openPool();
		generation = new AbortController();
		lastFinish = Date.now();
		stallMs *= 2;
	};
	const watchdog = setInterval(() => {
		if (swapping || outstanding === 0 || Date.now() - lastFinish < stallMs) return;
		swapping = swap().finally(() => (swapping = undefined));
	}, 250);

	const search = async (fen: Fen, searchDepth: number): Promise<Evaluation> => {
		for (;;) {
			await swapping;
			signal?.throwIfAborted();
			const current = generation;
			outstanding++;
			try {
				const evaluation = await pool.search(
					{ fen, limit: { kind: 'depth', depth: searchDepth }, multiPv: REVIEW_LINES },
					{ signal: signal ? AbortSignal.any([signal, current.signal]) : current.signal }
				);
				// A stopped search resolves with what it reached so far, which is not enough.
				signal?.throwIfAborted();
				if (current.signal.aborted) continue;
				lastFinish = Date.now();
				return evaluation;
			} catch (error) {
				if (signal?.aborted || !current.signal.aborted) throw error;
			} finally {
				outstanding--;
			}
		}
	};

	const quickPass = fens.map((fen, i) =>
		search(fen, Math.min(QUICK_DEPTH, depth)).then((evaluation) => {
			quick[i] = evaluation;
			report();
		})
	);
	const deepPass = fens.map((fen, i) =>
		search(fen, depth).then((evaluation) => {
			deep[i] = evaluation;
			done++;
			report();
			return evaluation;
		})
	);
	try {
		const [, evals] = await Promise.all([Promise.all(quickPass), Promise.all(deepPass)]);
		return evals;
	} finally {
		clearInterval(watchdog);
		await swapping;
		pool.dispose();
	}
}
