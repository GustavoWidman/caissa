import { opposite, parseSquare } from 'chessops/util';
import { attackersOf } from '#lib/chess/material.ts';
import { exchangeOf, hangingPieces, type PieceAt } from '#lib/chess/motifs.ts';
import { play, positionOf, sanOf, turnOf } from '#lib/chess/position.ts';
import type { Color, EngineLine, Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import type { MoveClass, MoveJudgement } from '#lib/review/index.ts';
import { pointsFor } from '#lib/review/points.ts';
import { ideaOf, ideaSentence, type Idea } from './ideas.ts';
import type { CoachBrush, CoachNote, CoachShape, CoachTone, ExplainArgs } from './index.ts';
import { arrow, capitalize, outlook, pieceName, sanLine, sideName } from './words.ts';

const LABEL: Readonly<Record<MoveClass, string>> = {
	brilliant: 'Brilliant',
	great: 'Great move',
	best: 'Best move',
	excellent: 'Excellent',
	good: 'Good move',
	book: 'Book move',
	forced: 'Forced',
	inaccuracy: 'Inaccuracy',
	mistake: 'Mistake',
	miss: 'Miss',
	blunder: 'Blunder'
};

const TONE: Readonly<Record<MoveClass, CoachTone>> = {
	brilliant: 'praise',
	great: 'praise',
	best: 'praise',
	excellent: 'neutral',
	good: 'neutral',
	book: 'neutral',
	forced: 'neutral',
	inaccuracy: 'warning',
	miss: 'warning',
	mistake: 'alarm',
	blunder: 'alarm'
};

/** Everything the explanations read, worked out once per move. */
interface Move {
	readonly fenBefore: Fen;
	readonly fenAfter: Fen;
	readonly uci: Uci;
	readonly mover: Color;
	readonly student: Color;
	/** Whether the student made the move. */
	readonly yours: boolean;
	readonly before: Evaluation;
	readonly after: Evaluation;
	readonly judgement: MoveJudgement;
	readonly best: EngineLine | null;
	/** The best line when the move played is not its first move. */
	readonly better: EngineLine | null;
	/** The opponent's best reply line. */
	readonly reply: EngineLine | null;
}

interface Explanation {
	readonly reason: string;
	readonly body: readonly string[];
	readonly shapes: readonly CoachShape[];
}

/** Explains why a move earned its judgement. */
export function explainMove(args: ExplainArgs): CoachNote {
	const { fenBefore, uci, judgement, student } = args;
	const mover = turnOf(fenBefore);
	const best = judgement.best;
	const move: Move = {
		...args,
		fenAfter: play(fenBefore, uci),
		mover,
		yours: mover === student,
		best,
		better: best && best.pv[0] !== uci ? best : null,
		reply: args.after.lines[0] ?? null
	};
	const cls = judgement.class;
	const { reason, body, shapes } = EXPLAIN[cls](move);
	return {
		tone: TONE[cls],
		headline: reason ? `${LABEL[cls]}. ${reason}` : `${LABEL[cls]}.`,
		body: body.filter(Boolean).join(' '),
		shapes
	};
}

const EXPLAIN: Readonly<Record<MoveClass, (move: Move) => Explanation>> = {
	brilliant: explainSacrifice,
	great: explainOnlyMove,
	best: (move) => ({ reason: '', body: [pointOf(move)], shapes: [] }),
	excellent: (move) => explainAlmost(move, 'a little more precise'),
	good: (move) => explainAlmost(move, 'more precise'),
	book: () => ({ reason: '', body: [], shapes: [] }),
	forced: () => ({ reason: 'It was the only legal move.', body: [], shapes: [] }),
	inaccuracy: (move) => explainError(move, FAULTS),
	mistake: (move) => explainError(move, FAULTS),
	blunder: (move) => explainError(move, FAULTS),
	miss: (move) => explainError(move, MISSED_FIRST)
};

/** The line that follows the move played: the best line, or the move and the best reply. */
function playedLine(move: Move): EngineLine {
	if (move.best && !move.better) return move.best;
	return {
		score: move.after.score,
		pv: [move.uci, ...(move.reply?.pv ?? [])],
		depth: move.after.depth
	};
}

function standing(move: Move, line: EngineLine): string {
	const side = sideName(move.mover, move.student);
	const points = pointsFor(line.score, move.mover);
	const is = move.yours ? 'are' : 'is';
	const keep = move.yours ? 'keep' : 'keeps';
	if (points >= 0.9) return `${side} ${is} winning.`;
	if (points >= 0.7) return `${side} ${keep} a clear advantage.`;
	if (points >= 0.55) return `${side} ${keep} a small edge.`;
	if (points >= 0.45) return 'The game stays level.';
	if (points >= 0.3) return `${side} ${is} a little worse.`;
	return 'This puts up the most resistance.';
}

/** What the move played achieves, or where it leaves the mover. */
function pointOf(move: Move): string {
	const line = playedLine(move);
	const idea = ideaOf(move.fenBefore, line);
	return idea.kind === 'quiet'
		? standing(move, line)
		: ideaSentence(move.fenBefore, line, idea, move.student);
}

function explainSacrifice(move: Move): Explanation {
	const offered = sacrificedPiece(move);
	const side = sideName(move.mover, move.student);
	const reason = offered ? `${side} ${move.yours ? 'offer' : 'offers'} the ${offered.role}.` : '';
	const line = playedLine(move);
	const moves = sanLine(move.fenBefore, line.pv, 5);
	const mates = line.score.kind === 'mate' && line.score.winner === move.mover;
	const body = mates ? `It forces mate: ${moves}.` : `The main line runs ${moves}.`;
	return { reason, body: [body, mates ? '' : standing(move, line)], shapes: [] };
}

function sacrificedPiece(move: Move): PieceAt | undefined {
	if (exchangeOf(move.fenBefore, move.uci) < 0) {
		const square = move.uci.slice(2, 4) as PieceAt['square'];
		const role = positionOf(move.fenAfter).board.getRole(parseSquare(square))!;
		return { square, role, color: move.mover };
	}
	return hangingPieces(move.fenAfter, move.mover)[0]?.piece;
}

function explainOnlyMove(move: Move): Explanation {
	const others = move.before.lines.filter((line) => line.pv[0] !== move.uci);
	const second = Math.max(...others.map((line) => pointsFor(line.score, move.mover)));
	const rest = second < 0.3 ? 'Every other move loses.' : 'Other moves were clearly worse.';
	return { reason: 'It was the only good move.', body: [pointOf(move), rest], shapes: [] };
}

function explainAlmost(move: Move, precise: string): Explanation {
	if (!move.better) return { reason: '', body: [pointOf(move)], shapes: [] };
	return {
		reason: '',
		body: [
			`${sanOf(move.fenBefore, move.better.pv[0]!)} was ${precise}.`,
			sameIdea(move) ? '' : betterPoint(move, '')
		],
		shapes: [arrow(move.better.pv[0]!, 'best')]
	};
}

function sameIdea(move: Move): boolean {
	return (
		ideaOf(move.fenBefore, playedLine(move)).kind === ideaOf(move.fenBefore, move.better!).kind
	);
}

/** What the better move does, as a sentence, or nothing when it is a quiet move. */
function betterPoint(move: Move, lead: string): string {
	if (!move.better) return '';
	const idea = ideaOf(move.fenBefore, move.better);
	if (idea.kind === 'quiet') return '';
	return lead + ideaSentence(move.fenBefore, move.better, idea, move.student);
}

/** A problem with the move played: why it lost points, with what shows it on the board. */
type Fault = (move: Move) => Explanation | undefined;

function explainError(move: Move, faults: readonly Fault[]): Explanation {
	const found = faults.reduce<Explanation | undefined>(
		(hit, fault) => hit ?? fault(move),
		undefined
	);
	const shapes: CoachShape[] = [arrow(move.uci, 'played')];
	if (move.yours && move.better) shapes.push(arrow(move.better.pv[0]!, 'best'));
	if (found) return { ...found, shapes: [...shapes, ...found.shapes] };
	return { reason: '', body: [betterMove(move)], shapes };
}

function betterMove(move: Move): string {
	if (!move.better) return '';
	const san = sanOf(move.fenBefore, move.better.pv[0]!);
	const keeps = outlook(pointsFor(move.better.score, move.mover));
	return keeps ? `${san} was better and keeps ${keeps}.` : `${san} held out better.`;
}

/** What the student should have played instead, when the move was the student's. */
function instead(move: Move): string {
	if (!move.yours) return '';
	return betterPoint(move, 'Instead, ') || betterMove(move);
}

/** The opponent's reply is a threat to the student, or the student's own chance. */
const answer = (move: Move): CoachBrush => (move.yours ? 'threat' : 'best');

const allowsMate: Fault = (move) => {
	const { reply, after } = move;
	const opponent = opposite(move.mover);
	if (!reply?.pv[0] || after.score.kind !== 'mate' || after.score.winner !== opponent)
		return undefined;
	const replySan = sanOf(move.fenAfter, reply.pv[0]);
	const n = after.score.moves;
	const reason = move.yours ? 'This allows mate.' : `${capitalize(move.mover)} allows mate.`;
	const body = move.yours
		? n <= 1
			? `${capitalize(opponent)} mates with ${replySan}.`
			: `${capitalize(opponent)} can force mate in ${n}, starting with ${replySan}.`
		: n <= 1
			? `Can you find it? ${replySan} is mate.`
			: `Can you find it? ${replySan} starts a mate in ${n}.`;
	return { reason, body: [body, instead(move)], shapes: [arrow(reply.pv[0], answer(move))] };
};

const missedMate: Fault = (move) => {
	const best = move.better;
	if (!best || best.score.kind !== 'mate' || best.score.winner !== move.mover) return undefined;
	const idea: Idea = { kind: 'mate', moves: best.score.moves };
	const side = sideName(move.mover, move.student);
	return {
		reason: `${side} missed mate.`,
		body: [ideaSentence(move.fenBefore, best, idea, move.student)],
		shapes: []
	};
};

const leftHanging: Fault = (move) => {
	const replyUci = move.reply?.pv[0];
	const loose = hangingPieces(move.fenAfter, move.mover).find(
		(hanging) => !replyUci || hanging.capture === replyUci
	);
	if (!loose) return undefined;
	const { piece, capture } = loose;
	const captureSan = sanOf(move.fenAfter, capture);
	const shapes = [arrow(capture, answer(move))];
	if (!move.yours)
		return {
			reason: `${capitalize(move.mover)} just left the ${piece.role} on ${piece.square} loose.`,
			body: [`Can you punish it? ${captureSan} wins it.`],
			shapes
		};
	const defended = attackersOf(
		positionOf(move.fenAfter).board,
		parseSquare(piece.square),
		piece.color
	).nonEmpty();
	const name = capitalize(pieceName(piece, move.student));
	return {
		reason: defended ? `${name} can be won.` : `${name} is undefended.`,
		body: [`${capitalize(opposite(move.mover))} takes it with ${captureSan}.`, instead(move)],
		shapes
	};
};

const TACTIC_NAME: Partial<Record<Idea['kind'], string>> = {
	fork: 'a fork',
	pin: 'a pin',
	skewer: 'a skewer',
	discovered: 'a discovered attack',
	capture: 'a winning capture',
	material: 'a tactic',
	promotion: 'a promotion'
};

const allowsTactic: Fault = (move) => {
	const { reply } = move;
	if (!reply?.pv[0]) return undefined;
	const idea = ideaOf(move.fenAfter, reply);
	const name = TACTIC_NAME[idea.kind];
	if (!name) return undefined;
	const sentence = ideaSentence(move.fenAfter, reply, idea, move.student);
	return {
		reason: move.yours ? `This allows ${name}.` : `${capitalize(move.mover)} allows ${name}.`,
		body: move.yours ? [sentence, instead(move)] : [`Can you find it? ${sentence}`],
		shapes: [arrow(reply.pv[0], answer(move))]
	};
};

const missedTactic: Fault = (move) => {
	if (!move.better) return undefined;
	const idea = ideaOf(move.fenBefore, move.better);
	const name = TACTIC_NAME[idea.kind];
	if (!name) return undefined;
	return {
		reason: `${sideName(move.mover, move.student)} missed ${name}.`,
		body: [ideaSentence(move.fenBefore, move.better, idea, move.student)],
		shapes: []
	};
};

const FAULTS: readonly Fault[] = [allowsMate, missedMate, leftHanging, allowsTactic, missedTactic];
const MISSED_FIRST: readonly Fault[] = [
	missedMate,
	missedTactic,
	allowsMate,
	leftHanging,
	allowsTactic
];
