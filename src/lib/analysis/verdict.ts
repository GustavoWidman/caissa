import type { Color } from '#lib/chess/types.ts';
import type { GameReview } from '#lib/review/index.ts';

/** What the coach says of a whole game, to the side it reviews for: a word, then a line. */
export interface GameVerdict {
	readonly headline: string;
	readonly body: string;
}

const count = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('#', `${n}`));

/**
 * The coach's verdict on a reviewed game for `student`: the headline by how accurately they
 * played, the line by the worst kind of move they made, as that is what the review leads to.
 */
export function gameVerdict(
	review: Pick<GameReview, 'accuracy' | 'counts'>,
	student: Color
): GameVerdict {
	const accuracy = review.accuracy[student];
	const { blunder, miss, mistake, inaccuracy } = review.counts[student];
	const headline =
		accuracy >= 90
			? 'Excellent game!'
			: accuracy >= 80
				? 'Well played!'
				: accuracy >= 65
					? 'Good effort.'
					: 'A tough game.';
	const body =
		blunder > 0
			? count(
					blunder,
					'One blunder stands out. Let’s look at it.',
					'# blunders stand out. Let’s look at them.'
				)
			: miss > 0
				? count(
						miss,
						'You missed one chance. Let’s find it.',
						'You missed # chances. Let’s find them.'
					)
				: mistake > 0
					? count(
							mistake,
							'Solid play, with one mistake to learn from.',
							'Solid play, with # mistakes to learn from.'
						)
					: inaccuracy > 0
						? 'A few inaccuracies, and nothing worse.'
						: 'Clean from start to finish.';
	return { headline, body };
}
