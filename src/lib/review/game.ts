import { replay, sanOf, turnOf } from '#lib/chess/position.ts';
import { explainMove } from '#lib/coach/index.ts';
import { gameAccuracy, moveAccuracy, performanceOf } from './accuracy.ts';
import type { GameReview, MoveClass, ReviewArgs, ReviewedPly } from './index.ts';
import { judgeMove } from './judge.ts';
import { expectedPoints } from './points.ts';

const NO_MOVES: Readonly<Record<MoveClass, number>> = {
	brilliant: 0,
	great: 0,
	best: 0,
	excellent: 0,
	good: 0,
	book: 0,
	forced: 0,
	inaccuracy: 0,
	mistake: 0,
	miss: 0,
	blunder: 0
};

/** The smallest swing in expected points worth calling a key moment, and how many to keep. */
const KEY_SWING = 0.1;
const KEY_MOMENTS = 5;

/** Reviews a finished or ongoing game, up to the last position that has an evaluation. */
export function reviewGame({ startFen, moves, evals, book, student }: ReviewArgs): GameReview {
	const fens = replay(startFen, moves);
	const reviewed = Math.max(0, Math.min(moves.length, evals.length - 1));
	const plies: ReviewedPly[] = [];
	for (let ply = 0; ply < reviewed; ply++) {
		const fenBefore = fens[ply]!;
		const fenAfter = fens[ply + 1]!;
		const uci = moves[ply]!;
		const [before, after] = [evals[ply]!, evals[ply + 1]!];
		const color = turnOf(fenBefore);
		const judgement = judgeMove({
			fenBefore,
			uci,
			before,
			after,
			book: book.isBook(fenAfter),
			previous: moves[ply - 1]
		});
		const note = explainMove({
			fenBefore,
			uci,
			before,
			after,
			judgement,
			student: student ?? color
		});
		plies.push({
			ply,
			color,
			uci,
			san: sanOf(fenBefore, uci),
			fenAfter,
			judgement,
			scoreAfter: after.score,
			note
		});
	}

	const winPercents = evals.slice(0, reviewed + 1).map((ev) => 100 * expectedPoints(ev.score));
	const scored = plies.map((ply) => ({
		color: ply.color,
		accuracy: moveAccuracy(100 * ply.judgement.loss)
	}));
	const accuracy = {
		white: gameAccuracy('white', scored, winPercents),
		black: gameAccuracy('black', scored, winPercents)
	};
	const counts = {
		white: countClasses(plies.filter((ply) => ply.color === 'white')),
		black: countClasses(plies.filter((ply) => ply.color === 'black'))
	};
	const swings = plies.map((ply) => ({
		ply: ply.ply,
		swing: Math.abs(winPercents[ply.ply + 1]! - winPercents[ply.ply]!) / 100
	}));
	return {
		plies,
		accuracy,
		counts,
		performance: {
			white: performanceOf(accuracy.white),
			black: performanceOf(accuracy.black)
		},
		opening: fens.reduce((found, fen) => book.opening(fen) ?? found, book.opening(startFen)),
		keyMoments: swings
			.filter((moment) => moment.swing >= KEY_SWING)
			.sort((a, b) => b.swing - a.swing)
			.slice(0, KEY_MOMENTS)
			.map((moment) => moment.ply)
	};
}

function countClasses(plies: readonly ReviewedPly[]): Record<MoveClass, number> {
	const counts = { ...NO_MOVES };
	for (const ply of plies) counts[ply.judgement.class]++;
	return counts;
}
