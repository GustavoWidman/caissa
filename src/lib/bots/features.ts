import { castlingSide, type Chess } from 'chessops/chess';
import { attacks, kingAttacks } from 'chessops/attacks';
import { SquareSet } from 'chessops/squareSet';
import type { NormalMove, Role, Square } from 'chessops/types';
import { opposite, squareFile, squareRank } from 'chessops/util';
import { moveOf, positionOf, uciOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';

/** Material in pawns. The king counts as nothing: it is never traded. */
export const VALUE: Readonly<Record<Role, number>> = {
	pawn: 1,
	knight: 3,
	bishop: 3,
	rook: 5,
	queen: 9,
	king: 0
};

/** What a move does on the board, read without any search. */
export interface MoveFeatures {
	readonly capture: boolean;
	readonly check: boolean;
	readonly pawn: boolean;
	readonly castle: boolean;
	/** The move clears the last piece from between the king and a rook it may still castle with. */
	readonly readiesCastle: boolean;
	/**
	 * Material the move wins at once, in pawns, assuming the opponent then takes the moved piece
	 * with its cheapest attacker when that pays. Negative when the move offers material.
	 */
	readonly net: number;
	/** A capture of an equal piece, knight or better, on a square the opponent can retake. */
	readonly trade: boolean;
	/**
	 * The move aims at the enemy king: it checks, adds an attack on the squares within two king
	 * steps of it, or storms a pawn toward a king castled on a wing.
	 */
	readonly kingZone: boolean;
	/** A sacrifice: at least two pawns offered by a move that also aims at the king. */
	readonly sacrifice: boolean;
	/** The moved piece newly attacks an enemy piece that is loose or worth more than it. */
	readonly threat: boolean;
	/**
	 * Playable but unusual: a flank pawn in the opening, a knight to the rim, an early queen
	 * sortie, or a king walk with queens on.
	 */
	readonly odd: boolean;
}

export function featuresOf(fen: Fen, uci: Uci): MoveFeatures {
	const pos = positionOf(fen);
	const move = moveOf(pos, uci);
	if (!move) throw new Error(`illegal move ${uci} in ${fen}`);
	return featuresOfMove(pos, move);
}

export function featuresOfMove(pos: Chess, move: NormalMove): MoveFeatures {
	const us = pos.turn;
	const them = opposite(us);
	const role = pos.board.getRole(move.from)!;
	const pawn = role === 'pawn';
	const enPassant = pawn && move.to === pos.epSquare && !pos.board.has(move.to);
	const castle = role === 'king' && castlingSide(pos, move) !== undefined;
	// Castling is encoded as the king taking its own rook.
	const taken = enPassant ? 'pawn' : castle ? undefined : pos.board.getRole(move.to);
	const fullmove = pos.fullmoves;
	const enemyKing = pos.board.kingOf(them);

	const after = pos.clone();
	after.play(move);
	const occupied = after.board.occupied;
	const placed = after.board.getRole(move.to) ?? role;

	const gained = (taken ? VALUE[taken] : 0) + (move.promotion ? VALUE[move.promotion] - 1 : 0);
	const loss = castle ? 0 : exposure(after, move.to, placed, them, us);
	const net = gained - loss;

	const check = after.isCheck();
	const trade =
		taken !== undefined &&
		VALUE[taken] >= 3 &&
		VALUE[taken] === VALUE[role] &&
		after.kingAttackers(move.to, them, occupied).nonEmpty();

	let kingZone = check;
	let threat = false;
	if (!castle) {
		const reachBefore = attacks({ role, color: us }, move.from, pos.board.occupied);
		const reachAfter = attacks({ role: placed, color: us }, move.to, occupied);
		if (enemyKing !== undefined && !kingZone) {
			const zone = zoneAround(enemyKing);
			kingZone =
				reachAfter.intersect(zone).size() > reachBefore.intersect(zone).size() ||
				(pawn && storms(move, us, enemyKing));
		}
		const targets = reachAfter.diff(reachBefore).intersect(after.board[them]);
		for (const square of targets) {
			const target = after.board.getRole(square)!;
			if (target === 'king' || target === 'pawn') continue;
			const guarded = after.kingAttackers(square, them, occupied).nonEmpty();
			if (!guarded || VALUE[target] > VALUE[placed]) threat = true;
		}
	}

	const readiesCastle = (['a', 'h'] as const).some((side) => {
		const path = after.castles.path[us][side];
		return (
			after.castles.rook[us][side] !== undefined &&
			path.intersects(pos.board.occupied) &&
			!path.intersects(occupied)
		);
	});

	return {
		capture: taken !== undefined,
		check,
		pawn,
		castle,
		readiesCastle,
		net,
		trade,
		kingZone,
		sacrifice: net <= -2 && kingZone,
		threat,
		odd: oddMove(pos, move, role, fullmove)
	};
}

/** The squares within two king steps of the king. */
function zoneAround(king: Square): SquareSet {
	let zone = kingAttacks(king).with(king);
	for (const square of zone) zone = zone.union(kingAttacks(square));
	return zone;
}

/** What the piece on `square` stands to lose there, in pawns. */
function exposure(
	after: Chess,
	square: Square,
	role: Role,
	them: 'white' | 'black',
	us: 'white' | 'black'
) {
	const occupied = after.board.occupied;
	const attackers = after.kingAttackers(square, them, occupied);
	if (attackers.isEmpty()) return 0;
	const cheapest = Math.min(
		...[...attackers].map((s) => {
			const r = after.board.getRole(s)!;
			// A king can take only an undefended piece, which the line below already covers.
			return r === 'king' ? Infinity : VALUE[r];
		})
	);
	if (after.kingAttackers(square, us, occupied).isEmpty()) return VALUE[role];
	return Math.max(0, VALUE[role] - cheapest);
}

/**
 * A pawn push on the file of a king that has left the centre for a wing, or beside it, past
 * the pawn's own third rank.
 */
function storms(move: NormalMove, us: 'white' | 'black', king: Square): boolean {
	const back = us === 'white' ? 7 : 0;
	if (squareRank(king) !== back || CENTRE.has(king)) return false;
	if (Math.abs(squareFile(move.to) - squareFile(king)) > 1) return false;
	const advanced = us === 'white' ? squareRank(move.to) : 7 - squareRank(move.to);
	return advanced >= 3;
}

const FLANK = SquareSet.fromFile(0)
	.union(SquareSet.fromFile(1))
	.union(SquareSet.fromFile(6))
	.union(SquareSet.fromFile(7));
const CENTRE = SquareSet.fromFile(3).union(SquareSet.fromFile(4));
const RIM = SquareSet.fromFile(0).union(SquareSet.fromFile(7));

function oddMove(pos: Chess, move: NormalMove, role: Role, fullmove: number): boolean {
	switch (role) {
		case 'pawn':
			return fullmove <= 12 && FLANK.has(move.from);
		case 'knight':
			return RIM.has(move.to);
		case 'queen':
			return fullmove <= 8;
		case 'king':
			return castlingSide(pos, move) === undefined && pos.board.queen.nonEmpty() && fullmove <= 30;
		default:
			return false;
	}
}

/**
 * The reply a person reaches for first: the capture that looks like it wins the most material,
 * by the same count as `net`. Undefined when no capture looks like it wins anything.
 */
export function naturalReply(fen: Fen): Uci | undefined {
	const pos = positionOf(fen);
	let best: { uci: Uci; net: number } | undefined;
	for (const [from, dests] of pos.allDests()) {
		for (const to of dests) {
			if (pos.board.get(to)?.color === pos.turn) continue;
			const promotes = pos.board.pawn.has(from) && (squareRank(to) === 0 || squareRank(to) === 7);
			const move: NormalMove = { from, to, promotion: promotes ? 'queen' : undefined };
			const f = featuresOfMove(pos, move);
			if (!f.capture || f.net < 1 || (best && f.net <= best.net)) continue;
			best = { uci: uciOf(pos, move), net: f.net };
		}
	}
	return best?.uci;
}
