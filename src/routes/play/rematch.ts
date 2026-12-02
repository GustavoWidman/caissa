import { botById } from '#lib/bots/roster.ts';
import { newGame } from '#lib/game/setup.ts';
import type { GameRecord } from '#lib/store/index.ts';
import { settings } from '#lib/store/settings.svelte.ts';
import { summarize } from '#lib/ui/games.ts';
import { launch } from './handoff.ts';

/**
 * Starts a new game against the bot of `game`, on the same side and clock, with the assists
 * new games start with. Returns false when the bot is no longer in the roster.
 */
export function rematchOf(game: GameRecord): boolean {
	const { opponent, you } = summarize(game);
	const bot = opponent.kind === 'bot' ? botById(opponent.botId) : undefined;
	if (!bot) return false;
	void launch(
		newGame({
			bot,
			color: you,
			timeControl: game.timeControl,
			assists: { ...settings.current.assists },
			playerName: settings.current.playerName
		})
	);
	return true;
}
