import { parseSquare } from 'chessops/util';
import { PIECE_VALUE, materialBalance } from '#lib/chess/material.ts';
import {
	discoveriesBy,
	exchangeOf,
	forkBy,
	lineTacticsBy,
	materialAlongPv,
	type PieceAt
} from '#lib/chess/motifs.ts';
import { legalMoves, positionOf, sanOf, turnOf } from '#lib/chess/position.ts';
import type { Color, EngineLine, Fen, SquareName } from '#lib/chess/types.ts';
import { capitalize, owner, pieceName, piecesName } from './words.ts';

/** What the first move of an engine line is for, as far as the coach can name it. */
export type Idea =
	| { readonly kind: 'mate'; readonly moves: number }
	| { readonly kind: 'fork'; readonly targets: readonly PieceAt[] }
	| { readonly kind: 'pin'; readonly front: PieceAt; readonly back: PieceAt }
	| { readonly kind: 'skewer'; readonly front: PieceAt; readonly back: PieceAt }
	| { readonly kind: 'discovered'; readonly target: PieceAt }
	| { readonly kind: 'capture'; readonly target: PieceAt }
	| { readonly kind: 'promotion' }
	| { readonly kind: 'material'; readonly gain: number; readonly target: PieceAt | undefined }
	| { readonly kind: 'quiet' };

/** The plies in which the mover must take something: the move, a reply and one more each. */
const HORIZON = 4;

/** The idea behind the first move of `line`, played by the side to move at `fen`. */
export function ideaOf(fen: Fen, line: EngineLine): Idea {
	const mover = turnOf(fen);
	const uci = line.pv[0];
	if (!uci || !legalMoves(fen).includes(uci)) return { kind: 'quiet' };
	if (line.score.kind === 'mate' && line.score.winner === mover)
		return { kind: 'mate', moves: line.score.moves };
	const position = positionOf(fen);
	const material = materialAlongPv(fen, line.pv);
	const early = material.captures.filter((c) => c.ply < HORIZON && c.by === mover);
	// The mover must take something early in the line, and a recapture that only restores the
	// balance wins nothing.
	const wins =
		material.gain >= 1 &&
		materialBalance(position.board, mover) + material.gain >= 1 &&
		early.length > 0;
	if (!wins) return uci.length === 5 ? { kind: 'promotion' } : { kind: 'quiet' };
	const fork = forkBy(fen, uci);
	if (fork) return { kind: 'fork', targets: fork.targets };
	const tactic = lineTacticsBy(fen, uci)[0];
	if (tactic) return { kind: tactic.kind, front: tactic.front, back: tactic.back };
	const discovery = discoveriesBy(fen, uci)[0];
	if (discovery) return { kind: 'discovered', target: discovery.target };
	const square = uci.slice(2, 4) as SquareName;
	const target = position.board.get(parseSquare(square));
	if (target && target.color !== mover && exchangeOf(fen, uci) > 0)
		return { kind: 'capture', target: { square, role: target.role, color: target.color } };
	if (uci.length === 5) return { kind: 'promotion' };
	const taken = early
		.map((capture) => capture.piece)
		.filter((piece) => PIECE_VALUE[piece.role] <= material.gain + 1)
		.sort((a, b) => PIECE_VALUE[b.role] - PIECE_VALUE[a.role]);
	return { kind: 'material', gain: material.gain, target: taken[0] };
}

/** A sentence saying what the move achieves, with the move in SAN as its subject. */
export function ideaSentence(fen: Fen, line: EngineLine, idea: Idea, student: Color): string {
	const san = sanOf(fen, line.pv[0]!);
	switch (idea.kind) {
		case 'mate':
			return idea.moves <= 1 ? `${san} is mate.` : `${san} forces mate in ${idea.moves}.`;
		case 'fork':
			return `${san} forks ${piecesName(idea.targets, student)}.`;
		case 'pin':
			return `${san} pins ${pieceName(idea.front, student)} to the ${idea.back.role}.`;
		case 'skewer':
			return `${san} skewers ${owner(idea.front.color, student)} ${idea.front.role} and wins the ${idea.back.role} behind it.`;
		case 'discovered':
			return `${san} uncovers an attack on ${pieceName(idea.target, student)}.`;
		case 'capture':
			return `${san} wins ${pieceName(idea.target, student)}.`;
		case 'promotion':
			return `${san} promotes the pawn.`;
		case 'material':
			return `${san} wins ${spoils(idea, student)}.`;
		case 'quiet':
			return '';
	}
}

/** The idea named for the side to move, without giving away the move. */
export function ideaHint(idea: Idea, student: Color): string {
	switch (idea.kind) {
		case 'mate':
			return idea.moves <= 1 ? 'You have mate in one.' : `You can force mate in ${idea.moves}.`;
		case 'fork':
			return `There is a fork against ${piecesName(idea.targets, student)}.`;
		case 'pin':
			return `You can pin ${pieceName(idea.front, student)}.`;
		case 'skewer':
			return `There is a skewer against ${owner(idea.front.color, student)} ${idea.front.role}.`;
		case 'discovered':
			return `There is a discovered attack against ${pieceName(idea.target, student)}.`;
		case 'capture':
			return `${capitalize(pieceName(idea.target, student))} is loose.`;
		case 'promotion':
			return 'Your pawn can promote.';
		case 'material':
			return idea.target
				? `There is a tactic against ${owner(idea.target.color, student)} ${idea.target.role}.`
				: 'There is a way to win material.';
		case 'quiet':
			return 'No tactic here. Look for a move that improves a piece.';
	}
}

function spoils(idea: Extract<Idea, { kind: 'material' }>, student: Color): string {
	if (idea.gain < 2) return 'a pawn';
	if (idea.target && PIECE_VALUE[idea.target.role] >= 3) return pieceName(idea.target, student);
	return 'material';
}
