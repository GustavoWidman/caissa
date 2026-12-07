import type { Evaluation, Fen } from '#lib/chess/types.ts';
import type { GameAnalysis, GameId, GameRecord, Store } from '#lib/store/index.ts';
import { ENGINE_BUILD, REVIEW_DEPTH } from './runner.ts';

/** Each position's evaluation from a search at review depth, or null where none has finished. */
export type DeepEvals = readonly (Evaluation | null)[];

/** An analysis with a full-depth evaluation of every position. */
export type CompleteAnalysis = GameAnalysis & { readonly evals: readonly Evaluation[] };

/** Whether a cached analysis covers this game at least as deep as asked. */
export function covers(
	analysis: GameAnalysis | undefined,
	game: Pick<GameRecord, 'moves'>,
	depth: number
): analysis is CompleteAnalysis {
	return (
		analysis !== undefined &&
		analysis.engine === ENGINE_BUILD &&
		analysis.depth >= depth &&
		analysis.evals.length === game.moves.length + 1 &&
		analysis.evals.every((evaluation) => evaluation !== null)
	);
}

/** Each evaluation in `evals` that is of the position at its index in `fens`, null for the rest. */
const matching = (evals: DeepEvals, fens: readonly Fen[]): DeepEvals =>
	fens.map((fen, i) => (evals[i]?.fen === fen ? evals[i]! : null));

/**
 * The full-depth evaluations a cached analysis holds for the positions `fens`: one per position,
 * null where it has none, or one of another position, as a takeback leaves behind.
 */
export function storedEvals(analysis: GameAnalysis | undefined, fens: readonly Fen[]): DeepEvals {
	const usable = analysis?.engine === ENGINE_BUILD && analysis.depth >= REVIEW_DEPTH;
	return usable ? matching(analysis.evals, fens) : fens.map(() => null);
}

/**
 * Merges full-depth evaluations of the positions `fens` into the cached analysis of the game.
 * Each position keeps the deeper of the two, the cached one on a tie, so a merge run twice comes
 * to the same record, and a full-depth entry never gives way to a shallower one.
 */
export function mergeAnalysis(
	stored: GameAnalysis | undefined,
	gameId: GameId,
	fens: readonly Fen[],
	found: DeepEvals
): GameAnalysis {
	const kept = storedEvals(stored, fens);
	const fresh = matching(found, fens);
	return {
		gameId,
		engine: ENGINE_BUILD,
		depth: REVIEW_DEPTH,
		evals: fens.map((_, i) => {
			const [old, now] = [kept[i] ?? null, fresh[i] ?? null];
			return !old || (now && now.depth > old.depth) ? now : old;
		})
	};
}

/** How long full-depth results wait to be stored, so a fast run writes about once a second. */
const SAVE_MS = 1000;

/**
 * Stores the full-depth evaluations of a game's positions as they land: at most once every
 * `SAVE_MS`, and once more on `flush`. Each write merges with what is stored.
 */
export function analysisSaver(store: Store, gameId: GameId) {
	let pending: { readonly fens: readonly Fen[]; readonly found: DeepEvals } | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const write = () => {
		clearTimeout(timer);
		timer = undefined;
		const next = pending;
		pending = undefined;
		if (!next?.found.some((evaluation) => evaluation !== null)) return Promise.resolve();
		return store.analyses
			.update(gameId, (stored) => mergeAnalysis(stored, gameId, next.fens, next.found))
			.catch((error: unknown) => console.error(error));
	};
	return {
		/** `found` holds an entry for each of the game's positions `fens`, null where none is found. */
		save(fens: readonly Fen[], found: DeepEvals) {
			pending = { fens, found };
			timer ??= setTimeout(write, SAVE_MS);
		},
		flush: write
	};
}
