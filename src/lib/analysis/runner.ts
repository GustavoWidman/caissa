import { replay } from '#lib/chess/position.ts';
import type { Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import type { EnginePool, SearchLimit } from '#lib/engine/index.ts';

/** Names the engine in cached analyses, so a new engine build re-analyses old games. */
export const ENGINE_BUILD = 'stockfish-19-lite';

export const REVIEW_LINES = 2;

export const REVIEW_DEPTH = 18;

/**
 * The most nodes a review search takes on its way to `REVIEW_DEPTH`. Most positions reach the
 * depth well short of it; the few that do not, such as mating attacks, would otherwise take
 * several seconds each. In WebKit on two engines, the cap took the slowest search from 4 to
 * 8 s down to 2 s, and moved no side's accuracy by more than a point, within what two
 * uncapped runs differ by.
 */
export const REVIEW_NODES = 2_000_000;

/** The search limit of a review at `depth`: the node cap holds for the full depth only. */
export const reviewLimit = (depth: number): SearchLimit =>
	depth >= REVIEW_DEPTH ? { kind: 'depth', depth, nodes: REVIEW_NODES } : { kind: 'depth', depth };

/** Depth of the first pass, which fills every position quickly so a summary shows at once. */
export const QUICK_DEPTH = 10;

export interface Progress {
	/**
	 * The best evaluation so far of each position from the start, up to the first one that has
	 * none yet. Covers the whole game once the quick pass is done.
	 */
	readonly evals: readonly Evaluation[];
	/** Each position's full-depth evaluation, or null where it has none yet. */
	readonly deep: readonly (Evaluation | null)[];
	/** Positions with a full-depth evaluation. */
	readonly done: number;
	readonly total: number;
}

/**
 * Evaluates every position of a game with `REVIEW_LINES` lines. A shallow pass over the whole
 * game runs first, then the full-depth pass, both in move order across the pool. A position
 * with a full-depth evaluation in `known` needs neither. `onProgress` fires at the start and as
 * each search finishes. Resolves with one full-depth evaluation per position.
 */
export async function analyseGame(args: {
	readonly pool: Pick<EnginePool, 'search'>;
	readonly startFen: Fen;
	readonly moves: readonly Uci[];
	readonly depth: number;
	/** Full-depth evaluations already in hand, by position: null or missing where there is none. */
	readonly known?: readonly (Evaluation | null)[];
	readonly signal?: AbortSignal;
	readonly onProgress?: (progress: Progress) => void;
}): Promise<Evaluation[]> {
	const { pool, depth, signal, onProgress } = args;
	const fens = replay(args.startFen, args.moves);
	const deep = fens.map((_, i) => args.known?.[i] ?? null);
	const quick: (Evaluation | undefined)[] = fens.map(() => undefined);
	const missing = fens.flatMap((_, i) => (deep[i] ? [] : [i]));
	let done = fens.length - missing.length;

	const report = () => {
		if (!onProgress) return;
		const evals: Evaluation[] = [];
		for (let i = 0; i < fens.length; i++) {
			const known = deep[i] ?? quick[i];
			if (!known) break;
			evals.push(known);
		}
		onProgress({ evals, deep: [...deep], done, total: fens.length });
	};

	const search = async (fen: Fen, searchDepth: number) => {
		const evaluation = await pool.search(
			{ fen, limit: reviewLimit(searchDepth), multiPv: REVIEW_LINES },
			{ signal }
		);
		signal?.throwIfAborted();
		return evaluation;
	};

	report();
	const quickPass = missing.map((i) =>
		search(fens[i]!, Math.min(QUICK_DEPTH, depth)).then((evaluation) => {
			quick[i] = evaluation;
			report();
		})
	);
	const deepPass = missing.map((i) =>
		search(fens[i]!, depth).then((evaluation) => {
			deep[i] = evaluation;
			done++;
			report();
		})
	);
	await Promise.all([...quickPass, ...deepPass]);
	return deep.map((evaluation) => evaluation!);
}
