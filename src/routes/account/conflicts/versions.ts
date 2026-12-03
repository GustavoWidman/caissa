import { replay } from '#lib/chess/position.ts';
import type { Fen, SquareName } from '#lib/chess/types.ts';
import type { GameRecord } from '#lib/store/index.ts';
import { summarize, type Outcome } from '#lib/ui/games.ts';

/** What the conflicts screen shows of one version of a game. */
export interface Version {
	/** The position the version ends on. */
	readonly fen: Fen;
	readonly lastMove: readonly [SquareName, SquareName] | null;
	readonly moves: string;
	readonly result: string;
	readonly played: string;
}

const RESULT: Readonly<Record<Outcome, string>> = {
	won: 'Won',
	lost: 'Lost',
	draw: 'Draw',
	unfinished: 'In progress'
};

/** Two versions of one game often differ by minutes, so the time shows beside the day. */
const PLAYED = new Intl.DateTimeFormat(undefined, {
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit'
});

export function versionOf(game: GameRecord): Version {
	const row = summarize(game);
	const last = game.moves.at(-1);
	return {
		fen: replay(game.startFen, game.moves).at(-1)!,
		lastMove: last ? [last.slice(0, 2) as SquareName, last.slice(2, 4) as SquareName] : null,
		moves: `${row.moves} ${row.moves === 1 ? 'move' : 'moves'}`,
		result: RESULT[row.outcome],
		played: `Last played ${PLAYED.format(game.updatedAt)}`
	};
}
