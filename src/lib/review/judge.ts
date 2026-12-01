import { PIECE_VALUE, materialBalance } from '#lib/chess/material.ts';
import { capturedSquare, exchangeOf, hangingPieces, materialAlongPv } from '#lib/chess/motifs.ts';
import { legalMoves, moveOf, play, positionOf, turnOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import type { JudgeArgs, MoveClass, MoveJudgement } from './index.ts';
import { pointsFor } from './points.ts';

/** Expected points given up against the best move, below which each class applies. */
const LOSS_CLASSES: readonly (readonly [MoveClass, number])[] = [
	['best', 0.005], // the engine's move, or level with it within search noise
	['excellent', 0.02],
	['good', 0.05],
	['inaccuracy', 0.1],
	['mistake', 0.2],
	['blunder', Infinity]
];

/** How much worse the second-best move must be for the best one to be great. */
const GREAT_GAP = 0.1;
/**
 * Brilliant: at least this much material given up, no other move already scoring `WINNING`,
 * and at least `BRILLIANT_AFTER` once it is played.
 */
const SACRIFICE = 2;
const WINNING = 0.85;
const BRILLIANT_AFTER = 0.5;
/** Miss: the best line was this good for the mover, and the move did not leave them lost. */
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
	// Mates among the other lines usually run through the same idea, so they do not count.
	const winningAnyway = others.some(
		(line) => line.score.kind === 'cp' && pointsFor(line.score, mover) >= WINNING
	);
	if (
		(byLoss === 'best' || byLoss === 'excellent') &&
		!winningAnyway &&
		playedPoints >= BRILLIANT_AFTER &&
		sacrificed(fenBefore, uci) >= SACRIFICE
	)
		return judged('brilliant');
	if (byLoss === 'best') {
		const second = Math.max(...others.map((line) => pointsFor(line.score, mover)));
		const onlyMove = others.length > 0 && playedPoints - second >= GREAT_GAP;
		return judged(onlyMove && !isRecapture(fenBefore, uci) ? 'great' : 'best');
	}
	const punishing =
		best !== null &&
		bestPoints >= PUNISHING &&
		(best.score.kind === 'mate' || materialAlongPv(fenBefore, best.pv).gain >= SACRIFICE);
	const givesBack = playedPoints < 0.5 + (bestPoints - 0.5) / 2;
	if (loss >= 0.05 && punishing && givesBack && playedPoints >= LOST) return judged('miss');
	return judged(byLoss);
}

/**
 * Material the move puts up for capture: what it loses by exchange on its square, or the
 * most any of the mover's pieces now loses to a capture.
 */
export function sacrificed(fen: Fen, uci: Uci): number {
	const mover = turnOf(fen);
	const loose = hangingPieces(play(fen, uci), mover)[0]?.gain ?? 0;
	return Math.max(-exchangeOf(fen, uci), loose);
}

/** A capture that wins back about as much as the mover is behind, so anyone would find it. */
function isRecapture(fen: Fen, uci: Uci): boolean {
	const pos = positionOf(fen);
	const move = moveOf(pos, uci)!;
	const taken = capturedSquare(pos, move);
	if (taken === undefined || exchangeOf(fen, uci) < 0) return false;
	const behind = -materialBalance(pos.board, pos.turn);
	return behind > 0 && behind >= PIECE_VALUE[pos.board.getRole(taken)!] - 1;
}
