import { moveOf, play, positionOf, replay, turnOf, uciOf } from '#lib/chess/position.ts';
import type { Color, Fen, Uci } from '#lib/chess/types.ts';
import type { Puzzle } from './index.ts';

/** The side the player solves for: the side to move once the opponent's first move is in. */
export const solverOf = (puzzle: Puzzle): Color =>
	turnOf(puzzle.fen) === 'white' ? 'black' : 'white';

/**
 * The positions from the puzzle's start through its first `progress` moves, then `extra`, a
 * move of the player's that left the solution.
 */
export function lineOf(puzzle: Puzzle, progress: number, extra: Uci | null = null): Fen[] {
	const fens = replay(puzzle.fen, puzzle.moves.slice(0, progress));
	if (extra) fens.push(play(fens.at(-1)!, extra));
	return fens;
}

/** `uci` as the solutions write it, castling as the king's two-square move, if it is legal. */
export function standardUci(fen: Fen, uci: Uci): Uci | undefined {
	const pos = positionOf(fen);
	const move = moveOf(pos, uci);
	return move && uciOf(pos, move);
}

/**
 * - `right`: the solution's move, with more of the solution to come.
 * - `solved`: the solution's last move, or any move that mates.
 * - `wrong`: anything else.
 */
export type Verdict = 'right' | 'solved' | 'wrong';

/**
 * Judges the player's `uci` with the first `progress` moves of the puzzle on the board. As on
 * lichess, a mate is always right, the solution's or not, since nothing can answer it.
 */
export function judge(puzzle: Puzzle, progress: number, uci: Uci): Verdict {
	const pos = positionOf(lineOf(puzzle, progress).at(-1)!);
	const move = moveOf(pos, uci);
	if (!move) return 'wrong';
	if (uciOf(pos, move) === puzzle.moves[progress])
		return progress + 1 >= puzzle.moves.length ? 'solved' : 'right';
	pos.play(move);
	return pos.isCheckmate() ? 'solved' : 'wrong';
}
