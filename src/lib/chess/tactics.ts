import { between } from 'chessops/attacks';
import type { Chess } from 'chessops/chess';
import { makeSquare, opposite, parseSquare, squareRank } from 'chessops/util';
import type { NormalMove, Square } from 'chessops';
import { PIECE_VALUE, attackersOf, attackersWithXrays, see, withTurn } from './material.ts';
import {
	capturedSquare,
	forkBy,
	hangingPieces,
	holds,
	lineTacticsBy,
	mateThreat,
	pieceAt,
	playMove,
	type PieceAt
} from './motifs.ts';
import { findMarks, findPins } from './overlays.ts';
import { fenOf, moveOf, positionOf } from './position.ts';
import type { Color, Fen, SquareName, Uci } from './types.ts';

/** One move of a line, with the positions on either side of it. */
interface Ply {
	readonly before: Chess;
	readonly after: Chess;
	readonly move: NormalMove;
	readonly uci: Uci;
	readonly by: Color;
	/** The moving piece, on the square it leaves. */
	readonly piece: PieceAt;
	readonly captured: PieceAt | undefined;
}

function walk(fen: Fen, pv: readonly Uci[], plies = pv.length): Ply[] {
	const out: Ply[] = [];
	let before = positionOf(fen);
	for (const uci of pv.slice(0, plies)) {
		const move = moveOf(before, uci);
		if (!move) break;
		const taken = capturedSquare(before, move);
		const after = before.clone();
		after.play(move);
		out.push({
			before,
			after,
			move,
			uci,
			by: before.turn,
			piece: pieceAt(before, move.from),
			captured: taken === undefined ? undefined : pieceAt(before, taken)
		});
		before = after;
	}
	return out;
}

/** The most the side to move wins with a legal capture on `square`, or -Infinity with none. */
function bestCaptureOn(pos: Chess, square: Square): number {
	let best = -Infinity;
	if (!pos.board[opposite(pos.turn)].has(square)) return best;
	for (const [from, dests] of pos.allDests())
		if (dests.has(square)) best = Math.max(best, see(pos.board, { from, to: square }));
	return best;
}

function onBackRank(king: Square, color: Color): boolean {
	return squareRank(king) === (color === 'white' ? 0 : 7);
}

/** Why a capture wins material, when the reason is one the board shows. */
export type CaptureReason =
	/** Nothing of the other side's can take back. */
	| { readonly kind: 'undefended' }
	/** A defender can't take back without exposing the piece behind it. */
	| {
			readonly kind: 'pinned-defender';
			readonly defender: PieceAt;
			readonly pinner: PieceAt;
			readonly behind: PieceAt;
	  }
	/** Taking back lets the capturing side mate at once. */
	| {
			readonly kind: 'mate-guard';
			readonly defender: PieceAt;
			/** The mate, in the position after the recapture. */
			readonly mate: Uci;
			readonly fenAfterRecapture: Fen;
			readonly backRank: boolean;
	  }
	/** The captured piece is worth more than the piece that takes it. */
	| { readonly kind: 'cheaper'; readonly by: PieceAt; readonly target: PieceAt }
	/** More attackers than defenders, counting pieces lined up behind one another. */
	| { readonly kind: 'outnumbered'; readonly attackers: number; readonly defenders: number };

/** The reason the capture `uci` wins material, or undefined when it doesn't or none is clear. */
export function captureReason(fen: Fen, uci: Uci): CaptureReason | undefined {
	const pos = positionOf(fen);
	const move = moveOf(pos, uci);
	if (!move) return undefined;
	const taken = capturedSquare(pos, move);
	if (taken === undefined) return undefined;
	const mover = pos.turn;
	const victim = opposite(mover);
	const after = pos.clone();
	after.play(move);
	const square = move.to;
	const exchange = see(pos.board, move);
	const defenders = [...attackersOf(after.board, square, victim)];
	if (!defenders.length) return exchange > 0 ? { kind: 'undefended' } : undefined;
	const pins = findPins(after, victim);
	for (const defender of defenders) {
		const pin = pins.find(
			(p) => p.pinned === defender && p.by !== square && !between(p.by, p.to).has(square)
		);
		if (!pin) continue;
		const named = {
			kind: 'pinned-defender',
			defender: pieceAt(after, defender),
			pinner: pieceAt(after, pin.by),
			behind: pieceAt(after, pin.to)
		} as const;
		if (pin.absolute) {
			if (after.dests(defender).has(square) || exchange <= 0) continue;
			const free = pos.board.clone();
			free.take(pin.by);
			if (see(free, move) <= 0) return named;
			continue;
		}
		if (exchange > 0 || !after.dests(defender).has(square)) continue;
		const retaken = after.clone();
		retaken.play({ from: defender, to: square });
		const lost = see(retaken.board, { from: pin.by, to: pin.to });
		const traded =
			PIECE_VALUE[pos.board.getRole(taken)!] - PIECE_VALUE[pos.board.getRole(move.from)!];
		if (lost > 0 && traded + lost > 0) return named;
	}
	if (defenders.length === 1) {
		const defender = defenders[0]!;
		if (after.dests(defender).has(square)) {
			const retaken = after.clone();
			retaken.play({ from: defender, to: square });
			const fenAfterRecapture = fenOf(retaken);
			const mate = mateThreat(fenAfterRecapture, mover);
			if (mate) {
				const king = retaken.board.kingOf(victim)!;
				const to = moveOf(retaken, mate)!.to;
				const backRank = onBackRank(king, victim) && squareRank(to) === squareRank(king);
				return {
					kind: 'mate-guard',
					defender: pieceAt(after, defender),
					mate,
					fenAfterRecapture,
					backRank
				};
			}
		}
	}
	if (exchange <= 0) return undefined;
	const capturer = pieceAt(pos, move.from);
	const target = pieceAt(pos, taken);
	if (PIECE_VALUE[target.role] > PIECE_VALUE[capturer.role])
		return { kind: 'cheaper', by: capturer, target };
	const attackers = attackersWithXrays(pos.board, taken, mover).size();
	const guards = attackersWithXrays(pos.board, taken, victim).size();
	if (attackers > guards) return { kind: 'outnumbered', attackers, defenders: guards };
	return undefined;
}

export type CheckKind =
	| { readonly kind: 'double-check' }
	/** The moved piece stepped off the line of `by`, which now gives check. */
	| { readonly kind: 'discovered-check'; readonly by: PieceAt };

/** A double or discovered check given by a move. */
export function checkKindOf(fen: Fen, uci: Uci): CheckKind | undefined {
	const played = playMove(fen, uci);
	if (!played) return undefined;
	const { after, to } = played;
	const checkers = [...after.ctx().checkers];
	if (checkers.length >= 2) return { kind: 'double-check' };
	const [checker] = checkers;
	if (checker === undefined || checker === to) return undefined;
	return { kind: 'discovered-check', by: pieceAt(after, checker) };
}

export interface DoubleAttack {
	readonly by: PieceAt;
	readonly target: PieceAt;
	/** The mate the moved piece threatens. */
	readonly mate: Uci;
}

/**
 * A move whose piece, standing safe, both threatens mate and attacks a piece it would win: the
 * other side can't meet both.
 */
export function doubleAttackBy(fen: Fen, uci: Uci): DoubleAttack | undefined {
	const played = playMove(fen, uci);
	if (!played) return undefined;
	const { before, after, to } = played;
	const from = makeSquare(to);
	const fenAfter = fenOf(after);
	const mate = mateThreat(fenAfter, before.turn);
	if (!mate || !mate.startsWith(from) || !holds(after, to)) return undefined;
	const loose = new Set(hangingPieces(fen, opposite(before.turn)).map((h) => h.piece.square));
	const target = hangingPieces(fenAfter, opposite(before.turn)).find(
		(h) =>
			h.capture.startsWith(from) &&
			h.piece.square !== mate.slice(2, 4) &&
			!loose.has(h.piece.square)
	);
	return target && { by: pieceAt(after, to), target: target.piece, mate };
}

export interface Trapped {
	readonly piece: PieceAt;
	/** It can't move because it is pinned, not for want of squares. */
	readonly pinned: boolean;
}

const TRAPPED = new Set(['trapped'] as const);

/**
 * The other side's pieces that a move leaves with no safe square and attacked so that taking
 * them wins all or nearly all they are worth. A king in check has no time to save anything, so
 * a check traps nothing.
 */
export function trappedBy(fen: Fen, uci: Uci): Trapped[] {
	const played = playMove(fen, uci);
	if (!played || played.after.isCheck()) return [];
	const { before, after } = played;
	const victim = opposite(before.turn);
	const trapped = (position: Fen) =>
		findMarks(position, TRAPPED).filter((mark) => mark.color === victim);
	const already = new Set(trapped(fen).map((mark) => mark.square));
	const pinned = new Set(findPins(after, victim).map((pin) => makeSquare(pin.pinned)));
	const hunter = withTurn(after, before.turn)!;
	return trapped(fenOf(after))
		.filter((mark) => !already.has(mark.square))
		.map((mark) => ({
			piece: pieceAt(after, parseSquare(mark.square)),
			pinned: pinned.has(mark.square)
		}))
		.filter(({ piece }) => {
			const square = parseSquare(piece.square);
			return bestCaptureOn(hunter, square) >= PIECE_VALUE[piece.role] - 1;
		});
}

/** A tactic against a defender, played by the side to move over the first plies of a line. */
export type DefenderTactic =
	/** The first move takes the piece that guarded the target. */
	| { readonly kind: 'removal'; readonly defender: PieceAt; readonly target: PieceAt }
	/** The defender takes back on `first` and leaves the target it also guarded. */
	| {
			readonly kind: 'overload';
			readonly defender: PieceAt;
			readonly first: SquareName;
			readonly target: PieceAt;
	  }
	/** The first move, not a capture, forces the defender off the square it guarded the target from. */
	| { readonly kind: 'deflection'; readonly defender: PieceAt; readonly target: PieceAt };

/**
 * A defender the side to move gets rid of before winning what it guarded: its second move wins
 * material with a capture that did not win at the start of the line.
 */
export function defenderTacticOf(fen: Fen, pv: readonly Uci[]): DefenderTactic | undefined {
	const [first, reply, later] = walk(fen, pv, 3);
	const target = later?.captured;
	if (!first || !reply || !later || !target) return undefined;
	if (later.move.to === first.move.to || later.move.to === reply.move.to) return undefined;
	const mover = first.by;
	const victim = opposite(mover);
	const square = later.move.to;
	if (see(later.before.board, later.move) <= 0 || bestCaptureOn(first.before, square) > 0)
		return undefined;
	const guards = attackersOf(first.before.board, square, victim);
	if (first.captured && guards.has(first.move.to))
		return { kind: 'removal', defender: first.captured, target };
	const defender = reply.piece;
	if (!guards.has(reply.move.from) || reply.by !== victim) return undefined;
	if (first.captured && reply.move.to === first.move.to)
		return { kind: 'overload', defender, first: makeSquare(first.move.to), target };
	const forced =
		reply.move.to === first.move.to ||
		first.after.isCheck() ||
		attackersOf(first.after.board, reply.move.from, mover).has(first.move.to);
	return !first.captured && forced ? { kind: 'deflection', defender, target } : undefined;
}

export interface Decoy {
	/** The piece lured, on the square it was lured to. */
	readonly piece: PieceAt;
	/** The move that cashes in, in the position after the capture. */
	readonly follow: Uci;
	readonly how: 'fork' | 'skewer' | 'check';
}

/**
 * A sacrifice that a piece takes, landing on a square where the next move forks, skewers or
 * checks it.
 */
export function decoyOf(fen: Fen, pv: readonly Uci[]): Decoy | undefined {
	const [offer, taker, follow] = walk(fen, pv, 3);
	if (!offer || !taker || !follow) return undefined;
	const square = offer.move.to;
	if (taker.move.to !== square || see(offer.before.board, offer.move) >= 0) return undefined;
	const piece = pieceAt(taker.after, square);
	const fenThen = fenOf(follow.before);
	if (forkBy(fenThen, follow.uci)?.targets.some((t) => t.square === piece.square))
		return { piece, follow: follow.uci, how: 'fork' };
	if (
		lineTacticsBy(fenThen, follow.uci).some(
			(t) => t.kind === 'skewer' && t.front.square === piece.square
		)
	)
		return { piece, follow: follow.uci, how: 'skewer' };
	if (piece.role === 'king' && follow.after.isCheck())
		return { piece, follow: follow.uci, how: 'check' };
	return undefined;
}

export interface Intermezzo {
	/** Index in the line of the in-between move. */
	readonly ply: number;
	/** The square of the capture left unanswered, taken on later. */
	readonly square: SquareName;
	readonly check: boolean;
}

/**
 * An in-between move by `side`: it could take on a square but first checks or captures elsewhere,
 * and takes on that square with its next move or the one after. The square is where the other
 * side just captured, or, at the start of the line, where the most valuable piece the line wins
 * stands, and then the in-between move must give check.
 */
export function intermezzoOf(fen: Fen, pv: readonly Uci[], side: Color): Intermezzo | undefined {
	const plies = walk(fen, pv, 9);
	const most = Math.max(
		0,
		...plies.filter((p) => p.by === side && p.captured).map((p) => PIECE_VALUE[p.captured!.role])
	);
	for (const [k, inBetween] of plies.slice(0, 5).entries()) {
		if (inBetween.by !== side) continue;
		const taken = plies[k - 1];
		const check = inBetween.after.isCheck();
		if (taken ? !check && !inBetween.captured : !check) continue;
		const { board } = inBetween.before;
		const squares = taken
			? taken.captured
				? [taken.move.to]
				: []
			: [...board[opposite(side)]].filter((sq) => PIECE_VALUE[board.getRole(sq)!] === most);
		for (const square of squares) {
			if (inBetween.move.to === square) continue;
			const couldTake = [...inBetween.before.allDests()].some(([, dests]) => dests.has(square));
			const retake = [plies[k + 2], plies[k + 4]].find(
				(p) => p?.by === side && p.move.to === square && p.captured
			);
			if (couldTake && retake) return { ply: k, square: makeSquare(square), check };
		}
	}
	return undefined;
}

export interface PromotionRun {
	/** The pawn's square at the start of the line. */
	readonly from: SquareName;
	readonly promotesOn: SquareName;
	/** Index in the line of the promoting move. */
	readonly ply: number;
}

/** A pawn of the side to move that promotes within the first five plies of a line. */
export function promotionRunOf(fen: Fen, pv: readonly Uci[]): PromotionRun | undefined {
	const plies = walk(fen, pv, 5);
	const mover = plies[0]?.by;
	const index = plies.findIndex((p) => p.by === mover && p.move.promotion);
	if (index < 0) return undefined;
	let square = plies[index]!.move.from;
	for (let k = index - 2; k >= 0; k -= 2)
		if (plies[k]!.move.to === square) square = plies[k]!.move.from;
	return {
		from: makeSquare(square),
		promotesOn: makeSquare(plies[index]!.move.to),
		ply: index
	};
}

/** Whether a mating line ends with a rook or queen mating the king along its own back rank. */
export function isBackRankMate(fen: Fen, pv: readonly Uci[]): boolean {
	const plies = walk(fen, pv);
	const last = plies.at(-1);
	if (!last?.after.isCheckmate() || last.by !== plies[0]!.by) return false;
	const role = last.piece.role;
	const victim = opposite(last.by);
	const king = last.after.board.kingOf(victim)!;
	return (
		(role === 'rook' || role === 'queen') &&
		onBackRank(king, victim) &&
		squareRank(last.move.to) === squareRank(king)
	);
}
