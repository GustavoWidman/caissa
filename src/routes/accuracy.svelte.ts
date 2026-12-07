import { accuracyOf } from '#lib/analysis/accuracy.ts';
import { covers } from '#lib/analysis/cache.ts';
import { REVIEW_DEPTH } from '#lib/analysis/runner.ts';
import type { GameId, GameRecord } from '#lib/store/index.ts';
import { summarize } from '#lib/ui/games.ts';
import { getStore } from './store.ts';

/** The player's accuracy in each finished game a review covers, for the lists of games. */
class Accuracies {
	/** Kept once found: a review, once it covers a game, stays. */
	byGame = $state<Record<GameId, number>>({});
	#reading = new Set<GameId>();

	/** Reads the accuracy of the games not known yet, a game reviewed since included. */
	async read(games: readonly GameRecord[]): Promise<void> {
		const wanted = games.filter(
			(game) => game.result && !(game.id in this.byGame) && !this.#reading.has(game.id)
		);
		if (!wanted.length) return;
		for (const game of wanted) this.#reading.add(game.id);
		const store = await getStore();
		for (const game of wanted) {
			const analysis = await store?.analyses.get(game.id).catch(() => undefined);
			this.#reading.delete(game.id);
			if (!covers(analysis, game, REVIEW_DEPTH)) continue;
			const you = summarize(game).you;
			this.byGame[game.id] = accuracyOf(game.startFen, game.moves, analysis.evals)[you];
		}
	}
}

export const accuracies = new Accuracies();
