import { between } from 'chessops/attacks';
import { makeSquare, opposite, parseSquare, squareRank } from 'chessops/util';
import { attackersOf, see } from '#lib/chess/material.ts';
import { backRankWeak, hangingPieces, holds, mateThreat, type PieceAt } from '#lib/chess/motifs.ts';
import { findPins } from '#lib/chess/overlays.ts';
import { moveOf, play, positionOf, sanOf } from '#lib/chess/position.ts';
import type { Color, Fen, SquareName, Uci } from '#lib/chess/types.ts';
import type { Idea } from './ideas.ts';
import { owner, pieceName } from './words.ts';

/** What a better move does about the position, as far as the board shows it. */
export type Purpose =
	| { readonly kind: 'stops-mate'; readonly square: SquareName }
	| { readonly kind: 'luft' }
	| { readonly kind: 'unpin'; readonly piece: PieceAt }
	| { readonly kind: 'rescue'; readonly piece: PieceAt }
	| { readonly kind: 'takes-attacker'; readonly attacker: PieceAt; readonly piece: PieceAt }
	| { readonly kind: 'trade'; readonly attacker: PieceAt }
	| { readonly kind: 'block'; readonly attacker: PieceAt; readonly piece: PieceAt }
	| { readonly kind: 'defend'; readonly piece: PieceAt }
	| { readonly kind: 'castle' }
	| { readonly kind: 'covers'; readonly square: SquareName }
	| { readonly kind: 'mate-threat'; readonly square: SquareName }
	| { readonly kind: 'threat'; readonly target: PieceAt; readonly develops: boolean };

/** The other side's answer to the move that was played instead, and its idea. */
export interface Threat {
	readonly fen: Fen;
	readonly uci: Uci;
	readonly idea: Idea;
}

const at = (fen: Fen, square: SquareName): PieceAt | undefined => {
	const piece = positionOf(fen).board.get(parseSquare(square));
	return piece && { square, role: piece.role, color: piece.color };
};

/** The purpose of `uci` at `fen`, checked against the position before and after it. */
export function purposeOf(fen: Fen, uci: Uci, threat: Threat | undefined): Purpose | undefined {
	const pos = positionOf(fen);
	const mover = pos.turn;
	const enemy = opposite(mover);
	const move = moveOf(pos, uci);
	if (!move) return undefined;
	const after = play(fen, uci);
	const afterPos = positionOf(after);
	const from = uci.slice(0, 2) as SquareName;
	const to = uci.slice(2, 4) as SquareName;

	const mate = mateThreat(fen, enemy);
	if (mate && !mateThreat(after, enemy))
		return { kind: 'stops-mate', square: mate.slice(2, 4) as SquareName };

	if (backRankWeak(fen, mover) && !backRankWeak(after, mover) && pos.board.pawn.has(move.from))
		return { kind: 'luft' };

	const involved = threat ? piecesOf(threat.idea) : undefined;
	const stillPinned = new Set(findPins(afterPos, mover).map((pin) => pin.pinned));
	for (const pin of findPins(pos, mover)) {
		const square = makeSquare(pin.pinned);
		if (square === from || stillPinned.has(pin.pinned)) continue;
		if (involved ? !involved.has(square) : !pin.absolute) continue;
		return { kind: 'unpin', piece: at(fen, square)! };
	}

	const attacker = threat && at(threat.fen, threat.uci.slice(0, 2) as SquareName);
	if (attacker && to === attacker.square && pos.board.get(parseSquare(to))?.role === attacker.role)
		return { kind: 'trade', attacker };

	const loose = hangingPieces(fen, mover);
	const stillLoose = new Set(hangingPieces(after, mover).map((h) => h.piece.square));
	const ordered = [...loose].sort(
		(a, b) => Number(involved?.has(b.piece.square)) - Number(involved?.has(a.piece.square))
	);
	for (const { piece, capture } of ordered) {
		if (piece.square === from) {
			if (!stillLoose.has(to)) return { kind: 'rescue', piece };
			continue;
		}
		if (stillLoose.has(piece.square)) continue;
		const by = at(fen, capture.slice(0, 2) as SquareName)!;
		if (to === by.square) return { kind: 'takes-attacker', attacker: by, piece };
		const line = between(parseSquare(by.square), parseSquare(piece.square));
		if (line.has(parseSquare(to))) return { kind: 'block', attacker: by, piece };
		const guards = (board: typeof pos.board) =>
			attackersOf(board, parseSquare(piece.square), mover).size();
		if (guards(afterPos.board) > guards(pos.board)) return { kind: 'defend', piece };
	}

	const castles = pos.board.king.has(move.from) && pos.board[mover].has(move.to);
	if (castles && threat && involvesKing(threat)) return { kind: 'castle' };

	if (threat) {
		const reply = threat.uci;
		const square = reply.slice(2, 4) as SquareName;
		const answer = moveOf(afterPos, reply);
		const played = moveOf(positionOf(threat.fen), reply);
		const sq = parseSquare(square);
		if (
			answer &&
			played &&
			see(afterPos.board, answer) < 0 &&
			see(positionOf(threat.fen).board, played) >= 0 &&
			attackersOf(afterPos.board, sq, mover).size() > attackersOf(pos.board, sq, mover).size()
		)
			return { kind: 'covers', square };
	}

	const mating = mateThreat(after, mover);
	if (mating && !mateThreat(fen, mover) && mating.startsWith(to))
		return { kind: 'mate-threat', square: mating.slice(2, 4) as SquareName };

	const wasLoose = new Set(hangingPieces(fen, enemy).map((h) => h.piece.square));
	const target = hangingPieces(after, enemy).find(
		(h) => h.capture.startsWith(to) && !wasLoose.has(h.piece.square)
	);
	if (target && holds(afterPos, parseSquare(to))) {
		const home = mover === 'white' ? 0 : 7;
		const role = pos.board.getRole(move.from);
		const develops = (role === 'knight' || role === 'bishop') && squareRank(move.from) === home;
		return { kind: 'threat', target: target.piece, develops };
	}
	return undefined;
}

function piecesOf(idea: Idea): Set<SquareName> {
	switch (idea.kind) {
		case 'capture':
			return new Set(
				idea.reason?.kind === 'pinned-defender'
					? [idea.target.square, idea.reason.defender.square]
					: [idea.target.square]
			);
		case 'fork':
			return new Set(idea.targets.map((t) => t.square));
		case 'pin':
		case 'skewer':
			return new Set([idea.front.square, idea.back.square]);
		case 'trapped':
			return new Set([idea.piece.square]);
		case 'removal':
		case 'deflection':
		case 'overload':
			return new Set([idea.defender.square, idea.target.square]);
		case 'discovered':
		case 'double-attack':
			return new Set([idea.target.square]);
		default:
			return new Set();
	}
}

function involvesKing(threat: Threat): boolean {
	const { idea } = threat;
	if (positionOf(play(threat.fen, threat.uci)).isCheck()) return true;
	switch (idea.kind) {
		case 'mate':
		case 'double-check':
		case 'discovered-check':
			return true;
		case 'fork':
			return idea.targets.some((t) => t.role === 'king');
		case 'pin':
		case 'skewer':
			return idea.back.role === 'king' || idea.front.role === 'king';
		default:
			return false;
	}
}

/** The better move's purpose as a sentence with the move in SAN as its subject, or ''. */
export function purposeSentence(fen: Fen, uci: Uci, purpose: Purpose, student: Color): string {
	const san = sanOf(fen, uci);
	const king = `${owner(positionOf(fen).turn, student)} king`;
	switch (purpose.kind) {
		case 'stops-mate':
			return `${san} stops the mate on ${purpose.square}.`;
		case 'luft':
			return `${san} gives ${king} a square off the back rank.`;
		case 'unpin':
			return `${san} breaks the pin on ${owner(purpose.piece.color, student)} ${purpose.piece.role}.`;
		case 'rescue':
			return `${san} moves ${pieceName(purpose.piece, student)} to safety.`;
		case 'takes-attacker':
			return `${san} takes ${pieceName(purpose.attacker, student)}, which was attacking ${pieceName(purpose.piece, student)}.`;
		case 'trade':
			return `${san} trades off ${pieceName(purpose.attacker, student)} first.`;
		case 'block':
			return `${san} blocks the ${purpose.attacker.role}'s attack on ${pieceName(purpose.piece, student)}.`;
		case 'defend':
			return `${san} defends ${pieceName(purpose.piece, student)}.`;
		case 'castle':
			return `${san} gets ${king} to safety.`;
		case 'covers':
			return `${san} covers ${purpose.square}.`;
		case 'mate-threat':
			return `${san} threatens mate on ${purpose.square}.`;
		case 'threat':
			return purpose.develops
				? `${san} develops with an attack on ${pieceName(purpose.target, student)}.`
				: `${san} attacks ${pieceName(purpose.target, student)}.`;
	}
}
