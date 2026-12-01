import { PIECE_VALUE, materialBalance } from '#lib/chess/material.ts';
import { capturedSquare, exchangeOf, materialAlongPv, sacrificeOf } from '#lib/chess/motifs.ts';
import { legalMoves, moveOf, positionOf, turnOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import type { JudgeArgs, MoveClass, MoveJudgement } from './index.ts';
import { pointsFor } from './points.ts';

const LOSS_CLASSES: readonly (readonly [MoveClass, number])[] = [
	['best', 0.005],
	['excellent', 0.02],
	['good', 0.05],
	['inaccuracy', 0.1],
	['mistake', 0.2],
	['blunder', Infinity]
];

const GREAT_GAP = 0.1;
const SACRIFICE = 2;
const WINNING = 0.85;
const BRILLIANT_AFTER = 0.5;
const PUNISHING = 0.7;
const LOST = 0.3;

/** Classifies one move. */
export function judgeMove(args: JudgeArgs): MoveJudgement {
	const { fenBefore, uci, before, after } = args;
	const mover = turnOf(fenBefore);
	const best = before.lines[0] ?? null;
	const bestPoints = pointsFor(best?.score ?? before.score, mover);
	const played = before.lines.find((line) => line.pv[0] === uci);
	const playedPoints = best?.pv[0] === uci ? bestPoints : pointsFor((played ?? after).score, mover);
	const loss = Math.max(0, bestPoints - playedPoints);
	const judged = (cls: MoveClass): MoveJudgement => ({ class: cls, loss, best });

	if (legalMoves(fenBefore).length === 1) return judged('forced');
	if (args.book) return judged('book');
	const byLoss = LOSS_CLASSES.find(([, below]) => loss < below)![0];
	const others = before.lines.filter((line) => line.pv[0] !== uci);
	const winningAnyway = others.some(
		(line) => line.score.kind === 'cp' && pointsFor(line.score, mover) >= WINNING
	);
	if (
		(byLoss === 'best' || byLoss === 'excellent') &&
		!winningAnyway &&
		playedPoints >= BRILLIANT_AFTER &&
		(sacrificeOf(fenBefore, uci)?.material ?? 0) >= SACRIFICE
	)
		return judged('brilliant');
	if (byLoss === 'best') {
		const second = Math.max(...others.map((line) => pointsFor(line.score, mover)));
		const onlyMove = others.length > 0 && playedPoints - second >= GREAT_GAP;
		return judged(onlyMove && !isObviousCapture(fenBefore, uci, args.previous) ? 'great' : 'best');
	}
	const punishing =
		best !== null &&
		bestPoints >= PUNISHING &&
		(best.score.kind === 'mate' || materialAlongPv(fenBefore, best.pv).gain >= SACRIFICE);
	const givesBack = playedPoints < 0.5 + (bestPoints - 0.5) / 2;
	if (loss >= 0.05 && punishing && givesBack && playedPoints >= LOST) return judged('miss');
	return judged(byLoss);
}

function isObviousCapture(fen: Fen, uci: Uci, previous: Uci | undefined): boolean {
	const pos = positionOf(fen);
	const move = moveOf(pos, uci)!;
	const taken = capturedSquare(pos, move);
	if (taken === undefined) return false;
	const value = PIECE_VALUE[pos.board.getRole(taken)!];
	const exchange = exchangeOf(fen, uci);
	if (exchange < 0) return false;
	if (value >= 3 && exchange >= value) return true;
	if (previous) return previous.slice(2, 4) === uci.slice(2, 4);
	const behind = -materialBalance(pos.board, pos.turn);
	return behind > 0 && behind >= value - 1;
}
