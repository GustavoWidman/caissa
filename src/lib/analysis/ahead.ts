import type { Evaluation, Fen } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { GameId, Store } from '#lib/store/index.ts';
import { analysisSaver, storedEvals } from './cache.ts';
import { REVIEW_DEPTH, REVIEW_LINES, reviewLimit } from './runner.ts';

/** The review's analysis of a game, done ahead while it is played. */
export interface ReviewAhead {
	/**
	 * The game's positions so far, and whether the engine is free: only while the player thinks.
	 * When it stops being free, the search under way stops at once and counts for nothing.
	 */
	update(fens: readonly Fen[], idle: boolean): void;
	/** Stops the search under way and stores what was found. The engine stays with its owner. */
	dispose(): void;
}

/**
 * Searches a game's positions at review depth, in move order, one at a time and only while
 * `idle` holds, on an engine it borrows from the game, and stores each result as the review
 * would. Nothing it finds shows during the game: the review that follows has only the positions
 * left to search.
 *
 * The engine is the bot's, once the bot has started it, and it sits idle while the player
 * thinks; the review never starts an engine of its own. Calls on an engine run in
 * call order, so stopping the search the moment the engine is wanted again leaves the bot's
 * first search behind one `stop` and a hash clear. The clear keeps the bot from finding the
 * review's deep lines in its hash, which would make it play stronger than its rating.
 */
export function reviewAhead(deps: {
	readonly store: Store;
	readonly gameId: GameId;
	/** The engine to borrow, or undefined while there is none. */
	readonly engine: () => Promise<Engine> | undefined;
}): ReviewAhead {
	const { store, gameId } = deps;
	const saver = analysisSaver(store, gameId);
	const stored = store.analyses.get(gameId).catch(() => undefined);
	let fens: readonly Fen[] = [];
	let found: (Evaluation | null)[] = [];
	let idle = false;
	let disposed = false;
	let running = false;
	/** Stops the search under way. */
	let current: AbortController | undefined;
	/** The engine the review searched on since its hash was last cleared. */
	let touched: Engine | undefined;

	/** Keeps each result of a position the game still has at its index. */
	const align = (next: readonly Fen[]) => {
		found = next.map((fen, i) => (found[i]?.fen === fen ? found[i]! : null));
		fens = next;
	};

	/** Stops the search under way and queues the hash clear right behind it, before any other call. */
	function release() {
		current?.abort();
		current = undefined;
		void touched?.newGame().catch(() => undefined);
		touched = undefined;
	}

	async function run() {
		if (running) return;
		running = true;
		try {
			const known = storedEvals(await stored, fens);
			found = fens.map((_, i) => found[i] ?? known[i] ?? null);
			const borrowed = deps.engine();
			if (!borrowed) return;
			const engine = await borrowed;
			for (;;) {
				const at = found.indexOf(null);
				if (!idle || disposed) return;
				if (at < 0) return release();
				const fen = fens[at]!;
				const { signal } = (current = new AbortController());
				touched = engine;
				const evaluation = await engine
					.search({ fen, limit: reviewLimit(REVIEW_DEPTH), multiPv: REVIEW_LINES }, { signal })
					.catch((error) => {
						if (!signal.aborted) throw error;
					});
				// A search stopped short has not reached review depth.
				if (!evaluation || signal.aborted) continue;
				current = undefined;
				if (fens[at] === fen) {
					found[at] = evaluation;
					saver.save(fens, [...found]);
				}
			}
		} catch (error) {
			if (!disposed) console.error(error);
		} finally {
			running = false;
		}
	}

	return {
		update(next, nextIdle) {
			if (disposed) return;
			align(next);
			idle = nextIdle;
			if (idle) void run();
			else release();
		},
		dispose() {
			disposed = true;
			release();
			void saver.flush();
		}
	};
}
