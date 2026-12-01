import { attacks, between, rookAttacks } from 'chessops/attacks';
import { SquareSet } from 'chessops/squareSet';
import type { Chess } from 'chessops/chess';
import { makeSquare, opposite, squareFile, squareRank } from 'chessops/util';
import type { NormalMove, Square } from 'chessops';
import { PIECE_VALUE, attackersOf, materialBalance, see, withTurn } from './material.ts';
import { findPins } from './overlays.ts';
import { fenOf, moveOf, positionOf, uciOf } from './position.ts';
import type { Color, Fen, Role, SquareName, Uci } from './types.ts';

export interface PieceAt {
	readonly square: SquareName;
	readonly role: Role;
	readonly color: Color;
}

function pieceAt(pos: Chess, square: Square): PieceAt {
	const piece = pos.board.get(square)!;
	return { square: makeSquare(square), role: piece.role, color: piece.color };
}

/** The position before and after a legal move, and the move itself. */
interface Played {
	readonly before: Chess;
	readonly after: Chess;
	readonly move: NormalMove;
	/** Where the moved piece stands afterwards: the king's square when castling. */
	readonly to: Square;
}

function playMove(fen: Fen, uci: Uci): Played | undefined {
	const before = positionOf(fen);
	const move = moveOf(before, uci);
	if (!move) return undefined;
	const after = before.clone();
	after.play(move);
	const to = after.board.has(move.to) && after.board.getColor(move.to) === before.turn;
	return { before, after, move, to: to ? move.to : after.board.kingOf(before.turn)! };
}

export interface Hanging {
	readonly piece: PieceAt;
	/** The opponent's capture that wins it. */
	readonly capture: Uci;
	/** Material the capture wins by exchange, in pawns. */
	readonly gain: number;
}

/** Pieces of `color` that the other side wins with a legal capture, most valuable loss first. */
export function hangingPieces(fen: Fen, color: Color): Hanging[] {
	const pos = withTurn(positionOf(fen), opposite(color));
	if (!pos) return [];
	const best = new Map<Square, Hanging>();
	for (const [from, dests] of pos.allDests()) {
		for (const to of dests.intersect(pos.board[color])) {
			const gain = see(pos.board, { from, to });
			if (gain <= 0 || (best.get(to)?.gain ?? 0) >= gain) continue;
			best.set(to, { piece: pieceAt(pos, to), capture: uciOf(pos, { from, to }), gain });
		}
	}
	return [...best.values()].sort((a, b) => b.gain - a.gain);
}

/** Whether no legal capture by the side to move wins back the piece on `square` or trades it. */
function holds(pos: Chess, square: Square): boolean {
	for (const [from, dests] of pos.allDests())
		if (dests.has(square) && see(pos.board, { from, to: square }) >= 0) return false;
	return true;
}

/** Whether `square` holds a target worth attacking for a piece of value `value`. */
function isTarget(pos: Chess, square: Square, value: number): boolean {
	const role = pos.board.getRole(square)!;
	if (role === 'king' || PIECE_VALUE[role] > value) return true;
	const color = pos.board.getColor(square)!;
	return role !== 'pawn' && attackersOf(pos.board, square, color).isEmpty();
}

export interface Fork {
	readonly by: PieceAt;
	readonly targets: readonly PieceAt[];
}

/**
 * The fork a move makes: the moved piece, standing safe, attacks two or more pieces that are
 * worth more than it, undefended, or the king.
 */
export function forkBy(fen: Fen, uci: Uci): Fork | undefined {
	const played = playMove(fen, uci);
	if (!played) return undefined;
	const { after, to } = played;
	const piece = after.board.get(to)!;
	const value = PIECE_VALUE[piece.role];
	const enemy = after.board[opposite(piece.color)];
	const targets = [...attacks(piece, to, after.board.occupied).intersect(enemy)].filter((sq) =>
		isTarget(after, sq, value)
	);
	if (targets.length < 2 || !holds(after, to)) return undefined;
	return { by: pieceAt(after, to), targets: targets.map((sq) => pieceAt(after, sq)) };
}

export interface LineTactic {
	readonly kind: 'pin' | 'skewer';
	readonly by: PieceAt;
	/** The piece nearer the attacker: the pinned piece, or the piece skewered off the line. */
	readonly front: PieceAt;
	/** The piece behind it, which the front piece shields or exposes. */
	readonly back: PieceAt;
}

/** Pins and skewers that the moved piece makes on its new square. */
export function lineTacticsBy(fen: Fen, uci: Uci): LineTactic[] {
	const played = playMove(fen, uci);
	if (!played) return [];
	const { after, to } = played;
	const piece = after.board.get(to)!;
	if (!after.board.sliders().has(to)) return [];
	if (!holds(after, to)) return [];
	const by = pieceAt(after, to);
	const pins: LineTactic[] = findPins(after, opposite(piece.color))
		.filter((pin) => pin.by === to)
		.map((pin) => ({
			kind: 'pin',
			by,
			front: pieceAt(after, pin.pinned),
			back: pieceAt(after, pin.to)
		}));
	const { board } = after;
	const enemy = board[opposite(piece.color)];
	const skewers: LineTactic[] = [];
	for (const front of attacks(piece, to, board.occupied).intersect(enemy)) {
		const frontRole = board.getRole(front)!;
		const beyond = attacks(piece, to, board.occupied.without(front))
			.intersect(enemy)
			.diff(attacks(piece, to, board.occupied));
		for (const back of beyond) {
			if (!between(to, back).has(front)) continue;
			const backRole = board.getRole(back)!;
			if (frontRole !== 'king' && PIECE_VALUE[frontRole] <= PIECE_VALUE[backRole]) continue;
			const cleared = board.clone();
			cleared.take(front);
			if (see(cleared, { from: to, to: back }) > 0)
				skewers.push({
					kind: 'skewer',
					by,
					front: pieceAt(after, front),
					back: pieceAt(after, back)
				});
		}
	}
	return [...pins, ...skewers];
}

export interface Discovery {
	/** The piece whose line the move opened. */
	readonly by: PieceAt;
	readonly target: PieceAt;
}

/** Attacks that a move uncovers: a piece of the mover's behind the moved piece now hits a target. */
export function discoveriesBy(fen: Fen, uci: Uci): Discovery[] {
	const played = playMove(fen, uci);
	if (!played) return [];
	const { before, after, move, to } = played;
	const { board } = after;
	const color = before.turn;
	const found: Discovery[] = [];
	for (const square of board[color].intersect(board.sliders()).without(to)) {
		const piece = board.get(square)!;
		const opened = attacks(piece, square, board.occupied)
			.diff(attacks(piece, square, before.board.occupied))
			.intersect(board[opposite(color)]);
		for (const target of opened)
			if (
				between(square, target).has(move.from) &&
				isTarget(after, target, PIECE_VALUE[piece.role])
			)
				found.push({ by: pieceAt(after, square), target: pieceAt(after, target) });
	}
	return found;
}

/** A move that would mate at once if `color` could move now. */
export function mateThreat(fen: Fen, color: Color): Uci | undefined {
	const pos = withTurn(positionOf(fen), color);
	if (!pos) return undefined;
	for (const [from, dests] of pos.allDests())
		for (const to of dests) {
			const move = { from, to, ...(promotes(pos, from, to) && { promotion: 'queen' as const }) };
			const after = pos.clone();
			after.play(move);
			if (after.isCheckmate()) return uciOf(pos, move);
		}
	return undefined;
}

function promotes(pos: Chess, from: Square, to: Square): boolean {
	return pos.board.pawn.has(from) && (squareRank(to) === 0 || squareRank(to) === 7);
}

/**
 * Whether the king of `color` sits on its back rank with no square to step forward to, while
 * the other side has a rook or queen that can reach that rank.
 */
export function backRankWeak(fen: Fen, color: Color): boolean {
	const { board } = positionOf(fen);
	const king = board.kingOf(color);
	const home = color === 'white' ? 0 : 7;
	const enemy = opposite(color);
	if (king === undefined || squareRank(king) !== home) return false;
	const heavy = board.rooksAndQueens().intersect(board[enemy]);
	const homeRank = SquareSet.fromRank(home);
	if (![...heavy].some((sq) => rookAttacks(sq, board.occupied).intersects(homeRank))) return false;
	const forward = home === 0 ? 1 : 6;
	for (let file = squareFile(king) - 1; file <= squareFile(king) + 1; file++) {
		if (file < 0 || file > 7) continue;
		const square = forward * 8 + file;
		if (!board[color].has(square) && attackersOf(board, square, enemy).isEmpty()) return false;
	}
	return true;
}

/** Pawns of `color` that could promote with their next move. */
export function promotionThreats(fen: Fen, color: Color): SquareName[] {
	const { board } = positionOf(fen);
	const seventh = color === 'white' ? 6 : 1;
	const step = color === 'white' ? 8 : -8;
	const enemy = board[opposite(color)].diff(board.king);
	return [...board.pieces(color, 'pawn')]
		.filter((square) => squareRank(square) === seventh)
		.filter((square) => {
			const ahead = square + step;
			const sides = [ahead - 1, ahead + 1].filter(
				(to) => Math.abs(squareFile(to) - squareFile(square)) === 1
			);
			return !board.has(ahead) || sides.some((to) => enemy.has(to));
		})
		.map(makeSquare);
}

export interface Capture {
	readonly ply: number;
	readonly by: Color;
	readonly piece: PieceAt;
}

export interface LineMaterial {
	/** Material the side to move gains over the line, in pawns. Negative when it loses some. */
	readonly gain: number;
	readonly captures: readonly Capture[];
}

/**
 * The material won or lost along an engine line, read from the side to move at `fen`. A line
 * that stops in the middle of an exchange is settled with the best capture left on the board.
 */
export function materialAlongPv(fen: Fen, pv: readonly Uci[]): LineMaterial {
	const pos = positionOf(fen);
	const side = pos.turn;
	const start = materialBalance(pos.board, side);
	const captures: Capture[] = [];
	for (const [ply, uci] of pv.entries()) {
		const move = moveOf(pos, uci);
		if (!move) break;
		const taken = capturedSquare(pos, move);
		if (taken !== undefined) captures.push({ ply, by: pos.turn, piece: pieceAt(pos, taken) });
		pos.play(move);
	}
	const settle = Math.max(0, ...hangingPieces(fenOf(pos), opposite(pos.turn)).map((h) => h.gain));
	const gain = materialBalance(pos.board, side) - start + (pos.turn === side ? settle : -settle);
	return { gain, captures };
}

/** The square of the piece a move captures, if any, en passant included. */
export function capturedSquare(pos: Chess, move: NormalMove): Square | undefined {
	const victim = pos.board.getColor(move.to);
	if (victim && victim !== pos.turn) return move.to;
	if (pos.board.pawn.has(move.from) && move.to === pos.epSquare)
		return move.to + (pos.turn === 'white' ? -8 : 8);
	return undefined;
}

/** The SEE of a move from the mover's side: what it wins, or loses when negative, by exchange. */
export function exchangeOf(fen: Fen, uci: Uci): number {
	const pos = positionOf(fen);
	const move = moveOf(pos, uci);
	return move ? see(pos.board, move) : 0;
}

export interface Sacrifice {
	readonly piece: PieceAt;
	/** Material put up for capture, in pawns, net of anything the move took. */
	readonly material: number;
}

/**
 * The material a move puts up for capture: what the moved piece loses by exchange, or the
 * most another piece that was safe before the move now loses, less what the move took.
 */
export function sacrificeOf(fen: Fen, uci: Uci): Sacrifice | undefined {
	const played = playMove(fen, uci);
	if (!played) return undefined;
	const { before, move, to } = played;
	const taken = capturedSquare(before, move);
	const captured = taken === undefined ? 0 : PIECE_VALUE[before.board.getRole(taken)!];
	const exchange = see(before.board, move);
	const wasLoose = new Set(hangingPieces(fen, before.turn).map((h) => h.piece.square));
	const loose = hangingPieces(fenOf(played.after), before.turn).find(
		(hanging) => hanging.piece.square !== makeSquare(to) && !wasLoose.has(hanging.piece.square)
	);
	if (loose && loose.gain - captured > -exchange)
		return { piece: loose.piece, material: loose.gain - captured };
	if (exchange < 0) return { piece: pieceAt(played.after, to), material: -exchange };
	return undefined;
}
