import type { Evaluation, Fen } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { GameId, Store } from '#lib/store/index.ts';
import { analysisSaver, storedEvals } from './cache.ts';
import { REVIEW_DEPTH, REVIEW_LINES, reviewLimit } from './runner.ts';

/** The review's analysis of a game, done ahead while it is played. */
export interface ReviewAhead {
	/**
	 * The game's positions so far, and whether a search may start: only while the player thinks,
	 * never while the bot searches. A search under way when that stops runs to its end.
	 */
	update(fens: readonly Fen[], idle: boolean): void;
	/** Stops the search under way, stores what was found, and lets the engine go. */
	dispose(): void;
}

/**
 * Searches a game's positions at review depth on one engine of its own, in move order, one at a
 * time and only while `idle` holds, and stores each result as the review would. Nothing it
 * finds shows during the game: the review that follows has only the positions left to search.
 */
export function reviewAhead(deps: {
	readonly store: Store;
	readonly gameId: GameId;
	readonly startEngine: () => Promise<Engine>;
}): ReviewAhead {
	const { store, gameId } = deps;
	const saver = analysisSaver(store, gameId);
	const controller = new AbortController();
	const stored = store.analyses.get(gameId).catch(() => undefined);
	let fens: readonly Fen[] = [];
	let found: (Evaluation | null)[] = [];
	let idle = false;
	let running = false;
	let engine: Promise<Engine> | undefined;

	/** Keeps each result of a position the game still has at its index. */
	const align = (next: readonly Fen[]) => {
		found = next.map((fen, i) => (found[i]?.fen === fen ? found[i]! : null));
		fens = next;
	};

	async function run() {
		if (running) return;
		running = true;
		try {
			const known = storedEvals(await stored, fens);
			found = fens.map((_, i) => found[i] ?? known[i] ?? null);
			engine ??= deps.startEngine();
			const searcher = await engine;
			for (;;) {
				const at = found.indexOf(null);
				if (!idle || at < 0 || controller.signal.aborted) return;
				const fen = fens[at]!;
				const evaluation = await searcher.search(
					{ fen, limit: reviewLimit(REVIEW_DEPTH), multiPv: REVIEW_LINES },
					{ signal: controller.signal }
				);
				if (controller.signal.aborted) return;
				if (fens[at] === fen) {
					found[at] = evaluation;
					saver.save(fens, [...found]);
				}
			}
		} catch (error) {
			if (!controller.signal.aborted) console.error(error);
		} finally {
			running = false;
		}
	}

	return {
		update(next, nextIdle) {
			if (controller.signal.aborted) return;
			align(next);
			idle = nextIdle;
			if (idle) void run();
		},
		dispose() {
			controller.abort();
			void engine?.then((e) => e.dispose()).catch(() => undefined);
			void saver.flush();
		}
	};
}
