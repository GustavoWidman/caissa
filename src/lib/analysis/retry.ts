import type { OpeningBook } from '#lib/chess/openings.ts';
import { play } from '#lib/chess/position.ts';
import type { Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import { judgeMove, type MoveClass, type MoveJudgement } from '#lib/review/index.ts';

/** How a second try at a position went. */
export type RetryVerdict = 'best' | 'good' | 'miss';

const VERDICTS: Readonly<Record<MoveClass, RetryVerdict>> = {
	brilliant: 'best',
	great: 'best',
	best: 'best',
	excellent: 'good',
	good: 'good',
	book: 'good',
	forced: 'best',
	inaccuracy: 'miss',
	mistake: 'miss',
	miss: 'miss',
	blunder: 'miss'
};

export const verdictOf = (judgement: MoveJudgement): RetryVerdict => VERDICTS[judgement.class];

/** The moves worth a second try: the student's own mistakes, misses and blunders. */
export const RETRY_CLASSES: ReadonlySet<MoveClass> = new Set(['mistake', 'miss', 'blunder']);

/**
 * Judges a new move in a reviewed position against the review's evaluation of it. A move the
 * cached lines already score needs no search; any other move has its position evaluated.
 */
export async function judgeRetry(args: {
	readonly fenBefore: Fen;
	readonly uci: Uci;
	readonly before: Evaluation;
	readonly previous: Uci | undefined;
	readonly book: OpeningBook;
	readonly evaluate: (fen: Fen) => Promise<Evaluation>;
}): Promise<MoveJudgement> {
	const { fenBefore, uci, before } = args;
	const fenAfter = play(fenBefore, uci);
	const known = before.lines.find((line) => line.pv[0] === uci);
	const after: Evaluation = known
		? { fen: fenAfter, depth: known.depth, score: known.score, lines: [] }
		: await args.evaluate(fenAfter);
	return judgeMove({
		fenBefore,
		uci,
		before,
		after,
		book: args.book.isBook(fenAfter),
		previous: args.previous
	});
}
