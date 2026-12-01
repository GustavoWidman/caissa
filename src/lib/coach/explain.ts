import { opposite } from 'chessops/util';
import { PIECE_VALUE } from '#lib/chess/material.ts';
import { hangingPieces, materialAlongPv, sacrificeOf, type PieceAt } from '#lib/chess/motifs.ts';
import { play, sanOf, turnOf } from '#lib/chess/position.ts';
import { captureReason } from '#lib/chess/tactics.ts';
import type { Color, EngineLine, Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import type { MoveClass, MoveJudgement } from '#lib/review/index.ts';
import { pointsFor } from '#lib/review/points.ts';
import { purposeOf, purposeSentence, type Threat } from './better.ts';
import {
	ideaName,
	ideaOf,
	ideaReason,
	ideaSentence,
	ideaTarget,
	lineRun,
	lineSentence,
	mateLine,
	outcomeOf,
	spoils,
	type Idea
} from './ideas.ts';
import type { CoachBrush, CoachNote, CoachShape, CoachTone, ExplainArgs } from './index.ts';
import { arrow, capitalize, numberedLine, outlook, pieceName, sideName } from './words.ts';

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

const MAX_SENTENCES = 3;

interface Move {
	readonly fenBefore: Fen;
	readonly fenAfter: Fen;
	readonly uci: Uci;
	readonly mover: Color;
	readonly student: Color;
	readonly yours: boolean;
	readonly before: Evaluation;
	readonly after: Evaluation;
	readonly judgement: MoveJudgement;
	readonly best: EngineLine | null;
	readonly better: EngineLine | null;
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
		body: body.filter(Boolean).slice(0, MAX_SENTENCES).join(' '),
		shapes
	};
}

const EXPLAIN: Readonly<Record<MoveClass, (move: Move) => Explanation>> = {
	brilliant: explainSacrifice,
	great: explainOnlyMove,
	best: (move) => ({ reason: '', body: pointOf(move), shapes: [] }),
	excellent: (move) => explainAlmost(move, 'a little more precise'),
	good: (move) => explainAlmost(move, 'more precise'),
	book: () => ({ reason: '', body: [], shapes: [] }),
	forced: () => ({ reason: 'It was the only legal move.', body: [], shapes: [] }),
	inaccuracy: (move) => explainError(move, FAULTS),
	mistake: (move) => explainError(move, FAULTS),
	blunder: (move) => explainError(move, FAULTS),
	miss: (move) => explainError(move, MISSED_FIRST)
};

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

/** What the line does, why it works and how it runs. */
function story(fen: Fen, line: EngineLine, idea: Idea, student: Color): [string, string, string] {
	return [
		ideaSentence(fen, line, idea, student),
		ideaReason(idea, student),
		lineSentence(fen, line, student)
	];
}

function pointOf(move: Move): string[] {
	const line = playedLine(move);
	const idea = ideaOf(move.fenBefore, line);
	if (idea.kind === 'quiet') return [standing(move, line)];
	return story(move.fenBefore, line, idea, move.student);
}

function explainSacrifice(move: Move): Explanation {
	const offered = sacrificeOf(move.fenBefore, move.uci)?.piece;
	const side = sideName(move.mover, move.student);
	const reason = offered ? `${side} ${move.yours ? 'offer' : 'offers'} the ${offered.role}.` : '';
	const line = playedLine(move);
	const mating = mateLine(move.fenBefore, line);
	if (mating && line.score.kind === 'mate' && line.score.winner === move.mover)
		return { reason, body: [`It forces mate: ${mating}.`], shapes: [] };
	const idea = ideaOf(move.fenBefore, line);
	if (idea.kind !== 'quiet' && idea.kind !== 'material')
		return { reason, body: story(move.fenBefore, line, idea, move.student), shapes: [] };
	const moves = numberedLine(move.fenBefore, line.pv, 5);
	return { reason, body: [`The main line runs ${moves}.`, standing(move, line)], shapes: [] };
}

function explainOnlyMove(move: Move): Explanation {
	const others = move.before.lines.filter((line) => line.pv[0] !== move.uci);
	const second = Math.max(...others.map((line) => pointsFor(line.score, move.mover)));
	const loses = second < 0.3 ? 'Every other move loses.' : 'Other moves were clearly worse.';
	const line = playedLine(move);
	const idea = ideaOf(move.fenBefore, line);
	if (idea.kind === 'quiet')
		return {
			reason: 'It was the only good move.',
			body: [standing(move, line), loses],
			shapes: []
		};
	const [sentence, ...rest] = story(move.fenBefore, line, idea, move.student);
	return { reason: sentence!, body: [...rest, alone(move, others, idea) ?? loses], shapes: [] };
}

/** Says the move's win is the only one, when the engine's other lines bear that out. */
function alone(move: Move, others: readonly EngineLine[], idea: Idea): string | undefined {
	if (idea.kind === 'mate') {
		const mates = others.some((l) => l.score.kind === 'mate' && l.score.winner === move.mover);
		return mates ? undefined : 'Nothing else forces mate.';
	}
	const wins = others.some((l) => materialAlongPv(move.fenBefore, l.pv).gain >= 1);
	return wins ? undefined : 'Nothing else wins material here.';
}

function explainAlmost(move: Move, precise: string): Explanation {
	const better = move.better;
	if (!better) return { reason: '', body: pointOf(move), shapes: [] };
	const idea = ideaOf(move.fenBefore, better);
	const point = sameIdea(move)
		? []
		: [betterPoint(move, undefined), idea.kind === 'quiet' ? '' : ideaReason(idea, move.student)];
	return {
		reason: '',
		body: [`${sanOf(move.fenBefore, better.pv[0]!)} was ${precise}.`, ...point],
		shapes: [arrow(better.pv[0]!, 'best')]
	};
}

function sameIdea(move: Move): boolean {
	return (
		ideaOf(move.fenBefore, playedLine(move)).kind === ideaOf(move.fenBefore, move.better!).kind
	);
}

/** What the better move does: what it wins, or its purpose, or nothing the board shows. */
function betterPoint(move: Move, threat: Threat | undefined): string {
	if (!move.better) return '';
	const uci = move.better.pv[0]!;
	const idea = ideaOf(move.fenBefore, move.better);
	if (idea.kind !== 'quiet') return ideaSentence(move.fenBefore, move.better, idea, move.student);
	const purpose = purposeOf(move.fenBefore, uci, threat);
	return purpose ? purposeSentence(move.fenBefore, uci, purpose, move.student) : '';
}

function betterMove(move: Move, threat: Threat | undefined): string {
	if (!move.better) return '';
	const point = betterPoint(move, threat);
	if (point) return point;
	const san = sanOf(move.fenBefore, move.better.pv[0]!);
	const keeps = outlook(pointsFor(move.better.score, move.mover));
	return keeps ? `${san} was better and keeps ${keeps}.` : `${san} held out better.`;
}

function instead(move: Move, threat: Threat | undefined): string {
	if (!move.yours || !move.better) return '';
	const idea = ideaOf(move.fenBefore, move.better);
	if (idea.kind === 'quiet') return betterMove(move, threat);
	const sentence = ideaSentence(move.fenBefore, move.better, idea, move.student);
	return `Instead, ${/^(You|The) /.test(sentence) ? sentence[0]!.toLowerCase() + sentence.slice(1) : sentence}`;
}

type Fault = (move: Move) => Explanation | undefined;

function explainError(move: Move, faults: readonly Fault[]): Explanation {
	const found = faults.reduce<Explanation | undefined>(
		(hit, fault) => hit ?? fault(move),
		undefined
	);
	const shapes: CoachShape[] = [arrow(move.uci, 'played')];
	if (move.yours && move.better) shapes.push(arrow(move.better.pv[0]!, 'best'));
	if (found) return { ...found, shapes: [...shapes, ...found.shapes] };
	return { reason: '', body: [betterMove(move, undefined)], shapes };
}

const answer = (move: Move): CoachBrush => (move.yours ? 'threat' : 'best');

const allowsMate: Fault = (move) => {
	const { reply, after } = move;
	const opponent = capitalize(opposite(move.mover));
	if (!reply?.pv[0] || after.score.kind !== 'mate' || after.score.winner === move.mover)
		return undefined;
	const replySan = sanOf(move.fenAfter, reply.pv[0]);
	const idea = ideaOf(move.fenAfter, reply);
	const where = idea.kind === 'mate' && idea.backRank ? ' on the back rank' : '';
	const n = after.score.moves;
	const mating = mateLine(move.fenAfter, reply);
	const reason = move.yours ? 'This allows mate.' : `${capitalize(move.mover)} allows mate.`;
	const body = move.yours
		? n <= 1
			? `${opponent} mates${where} with ${replySan}.`
			: mating
				? `${opponent} forces mate${where}: ${mating}.`
				: `${opponent} can force mate in ${n}, starting with ${replySan}.`
		: n <= 1
			? `Can you find it? ${replySan} is mate.`
			: `Can you find it? ${replySan} starts a mate in ${n}.`;
	const threat = { fen: move.fenAfter, uci: reply.pv[0], idea };
	return {
		reason,
		body: [body, instead(move, threat)],
		shapes: [arrow(reply.pv[0], answer(move))]
	};
};

const missedMate: Fault = (move) => {
	const best = move.better;
	if (!best || best.score.kind !== 'mate' || best.score.winner !== move.mover) return undefined;
	const idea = ideaOf(move.fenBefore, best);
	const mating = mateLine(move.fenBefore, best);
	return {
		reason: `${sideName(move.mover, move.student)} missed mate.`,
		body: [
			ideaSentence(move.fenBefore, best, idea, move.student),
			mating ? `The line runs ${mating}.` : ''
		],
		shapes: []
	};
};

/** The other side's best answer: the engine's, or the capture of a piece left loose. */
function replyLine(move: Move): EngineLine | undefined {
	if (move.reply?.pv[0]) return move.reply;
	const loose = hangingPieces(move.fenAfter, move.mover)[0];
	return loose && { score: move.after.score, pv: [loose.capture], depth: move.after.depth };
}

/** Ideas that win a piece without a named pattern: the headline names the piece instead. */
const PLAIN_WIN: ReadonlySet<Idea['kind']> = new Set(['capture', 'material']);

const allowsWin: Fault = (move) => {
	const reply = replyLine(move);
	if (!reply) return undefined;
	const first = reply.pv[0]!;
	const idea = ideaOf(move.fenAfter, reply, { fen: move.fenBefore, uci: move.uci });
	if (idea.kind === 'mate') return undefined;
	if (isRecapture(move, first)) {
		const whole = { ...reply, pv: [move.uci, ...reply.pv] };
		const outcome = outcomeOf(move.fenBefore, whole, { side: opposite(move.mover), lead: 1 });
		return outcome.trade || outcome.lineTrade
			? allowsIdea(move, reply, { kind: 'material' })
			: undefined;
	}
	if (idea.kind === 'quiet') {
		const loose = hangingPieces(move.fenAfter, move.mover).find((h) => h.capture === first);
		return loose && allowsCapture(move, reply, loose.piece);
	}
	return allowsIdea(move, reply, idea);
};

/** A capture that only takes back what the move took: the trade is even, the loss comes later. */
function isRecapture(move: Move, first: Uci): boolean {
	if (first.slice(2, 4) !== move.uci.slice(2, 4)) return false;
	const { captures } = materialAlongPv(move.fenBefore, [move.uci, first]);
	const value = (ply: number) => {
		const capture = captures.find((c) => c.ply === ply);
		return capture ? PIECE_VALUE[capture.piece.role] : 0;
	};
	return value(0) >= value(1);
}

/** The other side takes a piece the move left to be won, though its line wins nothing more. */
function allowsCapture(move: Move, reply: EngineLine, target: PieceAt): Explanation {
	const reason = captureReason(move.fenAfter, reply.pv[0]!);
	return allowsIdea(
		move,
		{ ...reply, pv: reply.pv.slice(0, 1) },
		{ kind: 'capture', target, reason }
	);
}

function allowsIdea(move: Move, reply: EngineLine, idea: Idea): Explanation {
	const { fenBefore, fenAfter, student } = move;
	const first = reply.pv[0]!;
	const san = sanOf(fenAfter, first);
	const shapes = [arrow(first, answer(move))];
	const why = ideaReason(idea, student);
	const whole = { ...reply, pv: [move.uci, ...reply.pv] };
	const view = { side: opposite(move.mover), lead: 1 };
	const line = lineSentence(fenBefore, whole, student, view);
	const won = spoils(outcomeOf(fenBefore, whole, view));
	const loose = idea.kind === 'capture' && idea.reason?.kind === 'undefended';
	if (!move.yours) {
		const mover = capitalize(move.mover);
		const name = ideaName(idea);
		const target = ideaTarget(fenAfter, reply, idea);
		if (loose)
			return {
				reason: `${mover} just left the ${idea.target.role} on ${idea.target.square} loose.`,
				body: [`Can you punish it? ${san} wins it.`, line],
				shapes
			};
		return {
			reason:
				name && !PLAIN_WIN.has(idea.kind)
					? `${mover} allows ${name}.`
					: `${mover} lets you win ${target ? pieceName(target, student) : won}.`,
			body: [`Can you find it? ${ideaSentence(fenAfter, reply, idea, student)}`, why, line],
			shapes
		};
	}
	const threat: Threat = { fen: fenAfter, uci: first, idea };
	const opponent = capitalize(opposite(move.mover));
	switch (idea.kind) {
		case 'capture': {
			const headline = loose
				? `${capitalize(pieceName(idea.target, student))} is undefended.`
				: `Your ${idea.target.square} ${idea.target.role} falls to ${san}.`;
			const takes = loose ? `${opponent} takes it with ${san}.` : why;
			return { reason: headline, body: [takes, line, instead(move, threat)], shapes };
		}
		case 'material':
			return {
				reason: `${opponent} wins ${won} by force.`,
				body: [lineRun(fenBefore, whole, view), instead(move, threat)],
				shapes
			};
		case 'intermezzo':
			return {
				reason: `${opponent} wins ${won} with an in-between move.`,
				body: [ideaSentence(fenAfter, reply, idea, student), line, instead(move, threat)],
				shapes
			};
		default:
			return {
				reason: ideaSentence(fenAfter, reply, idea, student),
				body: [why, line, instead(move, threat)],
				shapes
			};
	}
}

const missedWin: Fault = (move) => {
	const best = move.better;
	if (!best) return undefined;
	const fen = move.fenBefore;
	const idea = ideaOf(fen, best);
	if (idea.kind === 'quiet' || idea.kind === 'mate') return undefined;
	const side = sideName(move.mover, move.student);
	const san = sanOf(fen, best.pv[0]!);
	const [sentence, why, line] = story(fen, best, idea, move.student);
	switch (idea.kind) {
		case 'capture': {
			const trade = outcomeOf(fen, best).trade;
			const target = pieceName(idea.target, move.student);
			const won = trade && trade !== `a ${idea.target.role}` ? trade : target;
			return {
				reason: `${side} could have won ${won}.`,
				body: [`${san} takes ${won === target ? 'it' : target}.`, why, line],
				shapes: []
			};
		}
		case 'trapped':
			return {
				reason: `${side} could have trapped ${pieceName(idea.piece, move.student)}.`,
				body: [`${san} does it.`, why, line],
				shapes: []
			};
		case 'material':
			return {
				reason: `${side} could have won ${spoils(outcomeOf(fen, best))}.`,
				body: [lineRun(fen, best)],
				shapes: []
			};
		default:
			return {
				reason: `${side} missed ${ideaName(idea)}.`,
				body: [sentence, why, line],
				shapes: []
			};
	}
};

const FAULTS: readonly Fault[] = [allowsMate, missedMate, allowsWin, missedWin];
const MISSED_FIRST: readonly Fault[] = [missedMate, missedWin, allowsMate, allowsWin];
