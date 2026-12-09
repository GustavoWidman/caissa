import { loadOpeningBook, type OpeningBook } from '#lib/chess/openings.ts';
import { replay } from '#lib/chess/position.ts';
import type { Color, Evaluation } from '#lib/chess/types.ts';
import { createPool, type EnginePool } from '#lib/engine/index.ts';
import { reviewGame, type GameReview } from '#lib/review/index.ts';
import type { GameAnalysis, GameId, GameRecord, Store } from '#lib/store/index.ts';
import { analysisSaver, covers, storedEvals } from './cache.ts';
import { REVIEW_DEPTH, analyseGame, type Progress } from './runner.ts';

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

const REFRESH_MS = 200;

export class ReviewSession {
	phase = $state<ReviewPhase>({ kind: 'loading' });
	game = $state.raw<GameRecord | null>(null);
	evals = $state.raw<readonly Evaluation[]>([]);
	#book = $state.raw<OpeningBook | null>(null);
	#controller = new AbortController();

	/**
	 * Whether every position has an evaluation, so the review's figures stand for the whole
	 * game. They show from then on, and refine while the analysis runs.
	 */
	readonly evaluated: boolean = $derived(
		this.game !== null && this.evals.length === this.game.moves.length + 1
	);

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

	/**
	 * Loads the game and its analysis, and analyses what the analysis lacks. Run again after a
	 * failure, it goes on from what the failed run stored.
	 */
	async load(store: Store | null, id: GameId): Promise<void> {
		this.phase = { kind: 'loading' };
		try {
			const [game, cached, book] = await Promise.all([
				store?.games.get(id),
				store?.analyses.get(id),
				loadOpeningBook()
			]);
			if (!store || !game) {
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
			await this.#analyse(store, game, cached);
		} catch (error) {
			if (!this.#controller.signal.aborted)
				this.phase = {
					kind: 'failed',
					message: error instanceof Error ? error.message : String(error)
				};
		}
	}

	/**
	 * Analyses the positions the cached analysis has no full-depth evaluation of, and stores each
	 * one found as it lands, so the work done outlives the session.
	 */
	async #analyse(store: Store, game: GameRecord, cached: GameAnalysis | undefined) {
		const total = game.moves.length + 1;
		const fens = replay(game.startFen, game.moves);
		const known = storedEvals(cached, fens);
		const done = known.filter((evaluation) => evaluation !== null).length;
		this.phase = { kind: 'analysing', done, total };
		const signal = this.#controller.signal;
		const saver = analysisSaver(store, game.id);
		let pool: EnginePool | undefined;
		let latest: Progress | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			pool = await createPool();
			const evals = await analyseGame({
				pool,
				startFen: game.startFen,
				moves: game.moves,
				depth: REVIEW_DEPTH,
				known,
				signal,
				onProgress: (progress) => {
					latest = progress;
					saver.save(fens, progress.deep);
					timer ??= setTimeout(() => {
						timer = undefined;
						this.evals = latest!.evals;
						this.phase = { kind: 'analysing', done: latest!.done, total };
					}, REFRESH_MS);
				}
			});
			this.evals = evals;
			this.phase = { kind: 'ready' };
		} finally {
			clearTimeout(timer);
			pool?.dispose();
			await saver.flush();
		}
	}

	/** Stops any analysis still running. */
	dispose(): void {
		this.#controller.abort();
	}
}
