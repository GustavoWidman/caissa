import { loadOpeningBook, type OpeningBook } from '#lib/chess/openings.ts';
import type { Color, Evaluation } from '#lib/chess/types.ts';
import { createPool } from '#lib/engine/index.ts';
import { reviewGame, type GameReview } from '#lib/review/index.ts';
import type { GameId, GameRecord, Store } from '#lib/store/index.ts';
import { ENGINE_BUILD, REVIEW_DEPTH, analyseGame, covers, type Progress } from './runner.ts';

export type ReviewPhase =
	| { readonly kind: 'loading' }
	| { readonly kind: 'missing' }
	| { readonly kind: 'analysing'; readonly done: number; readonly total: number }
	| { readonly kind: 'ready' }
	| { readonly kind: 'failed'; readonly message: string };

/** The side the person played: the human one, or White in a game between two people. */
export function studentOf(game: GameRecord): Color {
	return game.black.kind === 'human' && game.white.kind !== 'human' ? 'black' : 'white';
}

/** How often streamed progress reaches the screen while the engines run. */
const REFRESH_MS = 200;

/**
 * One game's review: loads the game, reuses a cached analysis when it covers the game, or
 * analyses it on the engine pool and caches the result. `review` follows the evaluations as
 * they arrive.
 */
export class ReviewSession {
	phase = $state<ReviewPhase>({ kind: 'loading' });
	game = $state.raw<GameRecord | null>(null);
	evals = $state.raw<readonly Evaluation[]>([]);
	#book = $state.raw<OpeningBook | null>(null);
	#controller = new AbortController();

	readonly review: GameReview | null = $derived.by(() => {
		const { game, evals } = this;
		const book = this.#book;
		if (!game || !book || evals.length === 0) return null;
		return reviewGame({
			startFen: game.startFen,
			moves: game.moves,
			evals,
			book,
			student: studentOf(game)
		});
	});

	async load(store: Store | null, id: GameId): Promise<void> {
		const [game, cached, book] = await Promise.all([
			store?.games.get(id),
			store?.analyses.get(id),
			loadOpeningBook()
		]);
		if (!store || !game || game.deleted) {
			this.phase = { kind: 'missing' };
			return;
		}
		this.game = game;
		this.#book = book;
		if (covers(cached, game, REVIEW_DEPTH)) {
			this.evals = cached.evals;
			this.phase = { kind: 'ready' };
			return;
		}
		await this.#analyse(store, game);
	}

	async #analyse(store: Store, game: GameRecord) {
		const total = game.moves.length + 1;
		this.phase = { kind: 'analysing', done: 0, total };
		const signal = this.#controller.signal;
		const pool = await createPool();
		let latest: Progress | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			signal.throwIfAborted();
			const evals = await analyseGame({
				pool,
				startFen: game.startFen,
				moves: game.moves,
				depth: REVIEW_DEPTH,
				signal,
				onProgress: (progress) => {
					latest = progress;
					timer ??= setTimeout(() => {
						timer = undefined;
						this.evals = latest!.evals;
						this.phase = { kind: 'analysing', done: latest!.done, total };
					}, REFRESH_MS);
				}
			});
			clearTimeout(timer);
			this.evals = evals;
			this.phase = { kind: 'ready' };
			await store.analyses.put({
				gameId: game.id,
				engine: ENGINE_BUILD,
				depth: REVIEW_DEPTH,
				evals
			});
		} catch (error) {
			clearTimeout(timer);
			if (!signal.aborted)
				this.phase = {
					kind: 'failed',
					message: error instanceof Error ? error.message : String(error)
				};
		} finally {
			pool.dispose();
		}
	}

	/** Stops any analysis still running. */
	dispose(): void {
		this.#controller.abort();
	}
}
