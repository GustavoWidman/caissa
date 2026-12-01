import { opposite, parseSquare } from 'chessops/util';
import { backRankWeak, mateThreat, promotionThreats } from '#lib/chess/motifs.ts';
import { legalMoves, positionOf, sanOf, turnOf } from '#lib/chess/position.ts';
import type { Color, Evaluation, Fen } from '#lib/chess/types.ts';
import { ideaHint, ideaOf, ideaSentence } from './ideas.ts';
import type { CoachNote } from './index.ts';
import { arrow, capitalize, squaresOf } from './words.ts';

/**
 * A hint for the side to move. `level` 1 names the idea without the move, 2 points at the
 * piece to move, 3 gives the move.
 */
export function hintFor(args: {
	readonly fen: Fen;
	readonly evaluation: Evaluation;
	readonly level: 1 | 2 | 3;
}): CoachNote {
	const { fen, evaluation, level } = args;
	const line = evaluation.lines[0];
	const uci = line?.pv[0];
	if (!line || !uci || !legalMoves(fen).includes(uci))
		return { tone: 'neutral', headline: 'No move to suggest.', body: '', shapes: [] };
	const student = turnOf(fen);
	const idea = ideaOf(fen, line);
	const named = (idea.kind === 'quiet' && danger(fen, student)) || ideaHint(idea, student);
	if (level === 1) return { tone: 'neutral', headline: named, body: '', shapes: [] };
	const [from] = squaresOf(uci);
	if (level === 2) {
		const role = positionOf(fen).board.getRole(parseSquare(from))!;
		return {
			tone: 'neutral',
			headline: `Move your ${role}.`,
			body: named,
			shapes: [{ kind: 'circle', square: from, brush: 'best' }]
		};
	}
	return {
		tone: 'neutral',
		headline: `Play ${sanOf(fen, uci)}.`,
		body: ideaSentence(fen, line, idea, student) || named,
		shapes: [arrow(uci, 'best')]
	};
}

/** What the other side threatens, for when the best move is a quiet one. */
function danger(fen: Fen, student: Color): string | undefined {
	const opponent = opposite(student);
	if (mateThreat(fen, opponent)) return `${capitalize(opponent)} threatens mate.`;
	const pawn = promotionThreats(fen, opponent)[0];
	if (pawn) return `The ${opponent} pawn on ${pawn} is about to promote.`;
	if (backRankWeak(fen, student)) return 'Your back rank is weak.';
	return undefined;
}
