import { opposite, parseSquare } from 'chessops/util';
import { PIECE_VALUE, materialBalance } from '#lib/chess/material.ts';
import {
	discoveriesBy,
	exchangeOf,
	forkBy,
	hangingPieces,
	lineTacticsBy,
	materialAlongPv,
	type Capture,
	type PieceAt
} from '#lib/chess/motifs.ts';
import { fenOf, legalMoves, moveOf, play, positionOf, sanOf, turnOf } from '#lib/chess/position.ts';
import {
	captureReason,
	checkKindOf,
	decoyOf,
	defenderTacticOf,
	doubleAttackBy,
	intermezzoOf,
	isBackRankMate,
	promotionRunOf,
	trappedBy,
	type CaptureReason,
	type DefenderTactic
} from '#lib/chess/tactics.ts';
import type { Color, EngineLine, Fen, Role, SquareName, Uci } from '#lib/chess/types.ts';
import { capitalize, numberedLine, owner, pieceName, pieceRef, piecesName } from './words.ts';

/** What the first move of an engine line is for, as far as the board shows it. */
export type Idea =
	| { readonly kind: 'mate'; readonly moves: number; readonly backRank: boolean }
	| { readonly kind: 'double-check' }
	| { readonly kind: 'discovered-check'; readonly by: PieceAt }
	| { readonly kind: 'fork'; readonly targets: readonly PieceAt[] }
	| { readonly kind: 'double-attack'; readonly target: PieceAt; readonly mateOn: SquareName }
	| { readonly kind: 'pin'; readonly front: PieceAt; readonly back: PieceAt }
	| { readonly kind: 'skewer'; readonly front: PieceAt; readonly back: PieceAt }
	| { readonly kind: 'discovered'; readonly target: PieceAt }
	| {
			readonly kind: 'decoy';
			readonly piece: PieceAt;
			readonly follow: string;
			readonly how: 'fork' | 'skewer' | 'check';
	  }
	| { readonly kind: 'trapped'; readonly piece: PieceAt; readonly pinned: boolean }
	| DefenderTactic
	| {
			readonly kind: 'intermezzo';
			readonly san: string;
			/** The capture it answers, numbered, when the line or the move before shows it. */
			readonly after: string | undefined;
			readonly square: SquareName;
	  }
	| {
			readonly kind: 'capture';
			readonly target: PieceAt;
			readonly reason: CaptureReason | undefined;
	  }
	| { readonly kind: 'promotion'; readonly from: SquareName; readonly promotesOn: SquareName }
	| { readonly kind: 'material' }
	| { readonly kind: 'quiet' };

/** What a line wins, settled where it is decided. */
export interface Outcome {
	readonly gain: number;
	/** The most valuable piece the line wins outright, if one stands out. */
	readonly prize: PieceAt | undefined;
	/**
	 * Plies of the line up to the point where the material or the mate is decided, or undefined
	 * when the shown part of the line doesn't settle it.
	 */
	readonly plies: number | undefined;
	/** "a knight for a pawn": what the shown plies win, when they settle it. */
	readonly trade: string | undefined;
	/** The same over the whole line, when the engine's score bears it out. */
	readonly lineTrade: string | undefined;
}

const HORIZON = 5;
const SHOWN = 5;
const SHOWN_MATE = 3;
/** How far, in pawns, the engine's score may fall short of an unsettled line's material. */
const UNSETTLED_SLACK = 1.5;

/** The move before the line, when the line answers it: an in-between move needs it. */
export interface Previous {
	readonly fen: Fen;
	readonly uci: Uci;
}

/**
 * The most specific idea behind the first move of `line`, played by the side to move at
 * `fen`. Every idea but `material` is checked on the board; `material` is a line that wins
 * material for a reason none of the detectors names.
 */
export function ideaOf(fen: Fen, line: EngineLine, previous?: Previous): Idea {
	const mover = turnOf(fen);
	const uci = line.pv[0];
	if (!uci || !legalMoves(fen).includes(uci)) return { kind: 'quiet' };
	if (line.score.kind === 'mate' && line.score.winner === mover)
		return {
			kind: 'mate',
			moves: line.score.moves,
			backRank: line.score.moves <= SHOWN_MATE && isBackRankMate(fen, line.pv)
		};
	const material = materialAlongPv(fen, line.pv);
	const early = material.captures.filter((c) => c.ply < HORIZON && c.by === mover);
	const run = promotionRunOf(fen, line.pv);
	const wins =
		material.gain >= 1 &&
		materialBalance(positionOf(fen).board, mover) + material.gain >= 1 &&
		(early.length > 0 || run !== undefined);
	if (!wins)
		return run?.ply === 0
			? { kind: 'promotion', from: run.from, promotesOn: run.promotesOn }
			: { kind: 'quiet' };
	const cashes = (...pieces: PieceAt[]) => pieces.some((piece) => wonIn(early, piece));
	const check = checkKindOf(fen, uci);
	if (check?.kind === 'double-check') return { kind: 'double-check' };
	const fork = forkBy(fen, uci);
	if (fork && cashes(...fork.targets)) return { kind: 'fork', targets: fork.targets };
	if (check) return { kind: 'discovered-check', by: check.by };
	const attack = doubleAttackBy(fen, uci);
	if (attack && cashes(attack.target))
		return {
			kind: 'double-attack',
			target: attack.target,
			mateOn: attack.mate.slice(2, 4) as SquareName
		};
	const tactic = lineTacticsBy(fen, uci).find((t) => cashes(t.front, t.back));
	if (tactic) return { kind: tactic.kind, front: tactic.front, back: tactic.back };
	const discovery = discoveriesBy(fen, uci).find((d) => cashes(d.target));
	if (discovery) return { kind: 'discovered', target: discovery.target };
	const decoy = decoyOf(fen, line.pv);
	if (decoy) {
		const then = play(play(fen, uci), line.pv[1]!);
		return { kind: 'decoy', piece: decoy.piece, follow: sanOf(then, decoy.follow), how: decoy.how };
	}
	const trapped = trappedBy(fen, uci).find((t) => cashes(t.piece));
	if (trapped) return { kind: 'trapped', ...trapped };
	const defender = defenderTacticOf(fen, line.pv);
	if (defender) return defender;
	const start = previous?.fen ?? fen;
	const moves = previous ? [previous.uci, ...line.pv] : line.pv;
	const intermezzo = intermezzoOf(start, moves, mover);
	if (intermezzo) {
		const k = intermezzo.ply;
		const at = (n: number) => moves.slice(0, n).reduce<Fen>((pos, move) => play(pos, move), start);
		return {
			kind: 'intermezzo',
			san: sanOf(at(k), moves[k]!),
			after: k > (previous ? 1 : 0) ? numberedLine(at(k - 1), [moves[k - 1]!], 1) : undefined,
			square: intermezzo.square
		};
	}
	const taken = positionOf(fen).board.get(parseSquare(uci.slice(2, 4))!);
	if (taken && taken.color !== mover) {
		const reason = captureReason(fen, uci);
		if (reason || exchangeOf(fen, uci) > 0)
			return {
				kind: 'capture',
				target: { square: uci.slice(2, 4) as SquareName, role: taken.role, color: taken.color },
				reason
			};
	}
	if (run) return { kind: 'promotion', from: run.from, promotesOn: run.promotesOn };
	const outcome = outcomeOf(fen, line);
	return outcome.plies || outcome.lineTrade ? { kind: 'material' } : { kind: 'quiet' };
}

function wonIn(captures: readonly Capture[], piece: PieceAt): boolean {
	return captures.some((c) => c.piece.role === piece.role && c.piece.color === piece.color);
}

/**
 * How to read a line: for which side, and how many of its first moves come before the part
 * worth showing, such as the student's own move ahead of the answer that punishes it.
 */
export interface View {
	readonly side?: Color;
	readonly lead?: number;
}

/** What `line` wins for the side to move, or for `view.side`, and where that is decided. */
export function outcomeOf(fen: Fen, line: EngineLine, view: View = {}): Outcome {
	const mover = view.side ?? turnOf(fen);
	const sign = mover === turnOf(fen) ? 1 : -1;
	if (line.score.kind === 'mate')
		return {
			gain: 0,
			prize: undefined,
			plies: Math.min(line.pv.length, line.score.moves * 2 - 1),
			trade: undefined,
			lineTrade: undefined
		};
	const shown = line.pv.slice(0, SHOWN + (view.lead ?? 0));
	const gain = sign * materialAlongPv(fen, line.pv).gain;
	const { captures } = materialAlongPv(fen, shown);
	const pos = positionOf(fen);
	const start = materialBalance(pos.board, mover);
	const points: { won: number; settled: boolean }[] = [];
	for (const uci of shown) {
		const move = moveOf(pos, uci);
		if (!move) break;
		pos.play(move);
		const settled =
			!pos.isCheck() && (pos.turn === mover || !hangingPieces(fenOf(pos), mover).length);
		points.push({ won: materialBalance(pos.board, mover) - start, settled });
	}
	const most = Math.max(1, ...points.filter((p) => p.settled).map((p) => p.won));
	const cut = points.findIndex((p) => p.settled && p.won >= 1 && p.won >= most - 1);
	const plies = cut < 0 ? undefined : cut + 1;
	const prize = captures
		.filter((c) => c.by === mover && c.ply < (plies ?? shown.length))
		.map((c) => c.piece)
		.filter((piece) => PIECE_VALUE[piece.role] >= 3 && PIECE_VALUE[piece.role] <= gain)
		.sort((a, b) => PIECE_VALUE[b.role] - PIECE_VALUE[a.role])[0];
	const settledTrade =
		plies &&
		trade(
			captures.filter((c) => c.ply < plies),
			mover
		);
	const score = line.score.cp * (mover === 'white' ? 1 : -1);
	const believable = gain >= 1 && score >= (gain - UNSETTLED_SLACK) * 100;
	const lineTrade =
		(believable && trade(materialAlongPv(fen, line.pv).captures, mover)) || undefined;
	return { gain, prize, plies, trade: settledTrade || undefined, lineTrade };
}

/** A sentence saying what the move does, with the move in SAN as its subject. */
export function ideaSentence(fen: Fen, line: EngineLine, idea: Idea, student: Color): string {
	const san = sanOf(fen, line.pv[0]!);
	switch (idea.kind) {
		case 'mate':
			if (idea.moves <= 1) return idea.backRank ? `${san} is a back-rank mate.` : `${san} is mate.`;
			return idea.backRank
				? `${san} starts a back-rank mate in ${idea.moves}.`
				: `${san} forces mate in ${idea.moves}.`;
		case 'double-check':
			return `${san} is double check, so the king has to move.`;
		case 'discovered-check':
			return `${san} uncovers check from ${pieceName(idea.by, student)}.`;
		case 'fork':
			return `${san} forks ${piecesName(idea.targets, student)}.`;
		case 'double-attack':
			return `${san} attacks ${pieceName(idea.target, student)} and threatens mate on ${idea.mateOn}.`;
		case 'pin':
			return `${san} pins ${pieceName(idea.front, student)} to the ${idea.back.role}.`;
		case 'skewer':
			return `${san} skewers ${owner(idea.front.color, student)} ${idea.front.role} and wins the ${idea.back.role} behind it.`;
		case 'discovered':
			return `${san} uncovers an attack on ${pieceName(idea.target, student)}.`;
		case 'decoy':
			return `${san} lures ${owner(idea.piece.color, student)} ${idea.piece.role} to ${idea.piece.square}, where ${idea.follow} ${DECOY_FOLLOW[idea.how]}.`;
		case 'trapped':
			return `${san} traps ${pieceName(idea.piece, student)}.`;
		case 'removal':
			return `${san} removes ${pieceName(idea.defender, student)}, which guarded ${pieceName(idea.target, student)}.`;
		case 'overload':
			return `${san} overloads ${pieceName(idea.defender, student)}.`;
		case 'deflection':
			return `${san} drags ${pieceName(idea.defender, student)} away from ${pieceName(idea.target, student)}.`;
		case 'intermezzo': {
			const yours = turnOf(fen) === student;
			const side = yours ? 'you play' : `${capitalize(turnOf(fen))} plays`;
			const first = `${side} ${idea.san} first and ${yours ? 'take' : 'takes'} on ${idea.square} only after that.`;
			return idea.after ? `After ${idea.after}, ${first}` : capitalize(first);
		}
		case 'capture': {
			const whole =
				WHOLE.has(idea.reason?.kind) ||
				exchangeOf(fen, line.pv[0]!) >= PIECE_VALUE[idea.target.role];
			return `${san} ${whole ? 'wins' : 'takes'} ${pieceName(idea.target, student)}.`;
		}
		case 'promotion':
			return idea.promotesOn === line.pv[0]!.slice(2, 4)
				? `${san} promotes the pawn.`
				: `The ${idea.from[0]}-pawn runs through to ${idea.promotesOn} and promotes.`;
		case 'material':
			return `${san} wins ${spoils(outcomeOf(fen, line))} by force.`;
		case 'quiet':
			return '';
	}
}

/** Reasons a capture wins the whole piece, though the exchange on the square says otherwise. */
const WHOLE: ReadonlySet<string | undefined> = new Set([
	'undefended',
	'pinned-defender',
	'mate-guard'
]);

const DECOY_FOLLOW = {
	fork: 'forks it',
	skewer: 'skewers it',
	check: 'checks it'
} as const;

/** Why the idea works, at the moment it is decided, or nothing when the sentence says it all. */
export function ideaReason(idea: Idea, student: Color): string {
	switch (idea.kind) {
		case 'trapped':
			return idea.pinned ? "It is pinned, so it can't run." : 'It has no safe square.';
		case 'overload':
			return `It can't take back on ${idea.first} and still guard ${pieceName(idea.target, student)}.`;
		case 'capture':
			return captureSentence(idea.target, idea.reason, student);
		default:
			return '';
	}
}

function captureSentence(
	target: PieceAt,
	reason: CaptureReason | undefined,
	student: Color
): string {
	switch (reason?.kind) {
		case 'undefended':
			return 'Nothing defends it.';
		case 'pinned-defender':
			return `${capitalize(pieceRef(reason.defender, student))} can't take back, because ${pieceRef(reason.pinner, student)} pins it to ${owner(reason.behind.color, student)} ${reason.behind.role}.`;
		case 'mate-guard': {
			const mate = sanOf(reason.fenAfterRecapture, reason.mate);
			const what = reason.backRank ? 'a back-rank mate' : 'mate';
			return `${capitalize(pieceRef(reason.defender, student))} can't take back, because ${mate} would be ${what}.`;
		}
		case 'cheaper':
			return `It is worth more than the ${reason.by.role} that takes it.`;
		case 'outnumbered':
			return `It has ${COUNT[reason.attackers] ?? reason.attackers} attackers and only ${COUNT[reason.defenders] ?? reason.defenders} ${reason.defenders === 1 ? 'defender' : 'defenders'}.`;
		case undefined:
			return '';
	}
}

const COUNT: Readonly<Record<number, string>> = { 1: 'one', 2: 'two', 3: 'three', 4: 'four' };

/** "After 12.Bxf6 Qxf6 13.Nxd5, you have won a pawn.", or nothing when one move says it all. */
export function lineSentence(fen: Fen, line: EngineLine, student: Color, view: View = {}): string {
	const { plies, trade: won } = outcomeOf(fen, line, view);
	if (!plies || plies - (view.lead ?? 0) < 2 || !won || line.score.kind === 'mate') return '';
	const mover = view.side ?? turnOf(fen);
	const side = mover === student ? 'you have' : `${capitalize(mover)} has`;
	return `After ${numberedLine(fen, line.pv, plies)}, ${side} won ${won}.`;
}

/**
 * "a knight for a pawn": what `side` took against what it gave, cancelling like for like and
 * then equal values.
 */
function trade(captures: readonly Capture[], side: Color): string {
	const won = captures.filter((c) => c.by === side).map((c) => c.piece.role);
	const lost = captures.filter((c) => c.by !== side).map((c) => c.piece.role);
	const cancel = (same: (a: Role, b: Role) => boolean) => {
		for (const role of [...won]) {
			const match = lost.findIndex((r) => same(r, role));
			if (match < 0) continue;
			lost.splice(match, 1);
			won.splice(won.indexOf(role), 1);
		}
	};
	cancel((a, b) => a === b);
	cancel((a, b) => PIECE_VALUE[a] === PIECE_VALUE[b]);
	const list = (roles: Role[]) =>
		[...new Set(roles)]
			.sort((a, b) => PIECE_VALUE[b] - PIECE_VALUE[a])
			.map((role) => {
				const n = roles.filter((r) => r === role).length;
				return n === 1 ? `a ${role}` : `${COUNT[n] ?? n} ${role}s`;
			})
			.join(' and ');
	if (!won.length) return '';
	return lost.length ? `${list(won)} for ${list(lost)}` : list(won);
}

/**
 * "The line runs 12...Qxd1 13.Nxf6+ gxf6.", up to where the material is settled, or its first
 * moves when they don't settle it.
 */
export function lineRun(fen: Fen, line: EngineLine, view: View = {}): string {
	const lead = view.lead ?? 0;
	const plies = outcomeOf(fen, line, view).plies ?? Math.min(line.pv.length, SHOWN + lead);
	if (plies - lead < 2) return '';
	return `The line runs ${numberedLine(fen, line.pv, plies)}.`;
}

/** The forced mate as a numbered line, when the line shows all of it. */
export function mateLine(fen: Fen, line: EngineLine): string {
	if (line.score.kind !== 'mate') return '';
	const plies = line.score.moves * 2 - 1;
	if (plies < 2 || plies > SHOWN || line.pv.length < plies) return '';
	return numberedLine(fen, line.pv, plies);
}

/** "a pawn", "a piece", "the queen" or the like: what a line wins. */
export function spoils(outcome: Outcome): string {
	const { gain, prize } = outcome;
	if (outcome.trade) return outcome.trade;
	if (outcome.lineTrade) return outcome.lineTrade;
	if (prize) return PRIZE[prize.role];
	if (gain < 2) return 'a pawn';
	if (gain < 3) return 'two pawns';
	return 'material';
}

const PRIZE: Readonly<Record<Role, string>> = {
	pawn: 'a pawn',
	knight: 'a piece',
	bishop: 'a piece',
	rook: 'a rook',
	queen: 'the queen',
	king: 'the king'
};

/** The noun for a named pattern, or undefined when the idea is not one. */
export function ideaName(idea: Idea): string | undefined {
	return NAME[idea.kind];
}

const NAME: Partial<Record<Idea['kind'], string>> = {
	'double-check': 'a double check',
	'discovered-check': 'a discovered check',
	fork: 'a fork',
	'double-attack': 'a double attack',
	pin: 'a pin',
	skewer: 'a skewer',
	discovered: 'a discovered attack',
	decoy: 'a decoy',
	trapped: 'a trapped piece',
	removal: 'removing the defender',
	overload: 'an overloaded defender',
	deflection: 'a deflection',
	intermezzo: 'an in-between move',
	promotion: 'a promotion'
};

/** The piece a line wins, for headlines such as "You could have won the knight on c6." */
export function ideaTarget(fen: Fen, line: EngineLine, idea: Idea): PieceAt | undefined {
	switch (idea.kind) {
		case 'capture':
			return idea.target;
		case 'trapped':
			return idea.piece;
		case 'removal':
		case 'overload':
		case 'deflection':
			return idea.target;
		default:
			return outcomeOf(fen, line).prize;
	}
}

/** The idea named for the side to move, without giving away the move. */
export function ideaHint(fen: Fen, line: EngineLine, idea: Idea, student: Color): string {
	const won = () => spoils(outcomeOf(fen, line));
	switch (idea.kind) {
		case 'mate':
			return idea.moves <= 1 ? 'You have mate in one.' : `You can force mate in ${idea.moves}.`;
		case 'double-check':
			return `A double check wins ${won()}.`;
		case 'discovered-check':
			return `A discovered check wins ${won()}.`;
		case 'fork':
			return `There is a fork against ${piecesName(idea.targets, student)}.`;
		case 'double-attack':
			return `One move can threaten mate and attack ${pieceName(idea.target, student)}.`;
		case 'pin':
			return `You can pin ${pieceName(idea.front, student)}.`;
		case 'skewer':
			return `There is a skewer against ${owner(idea.front.color, student)} ${idea.front.role}.`;
		case 'discovered':
			return `There is a discovered attack against ${pieceName(idea.target, student)}.`;
		case 'decoy':
			return `A sacrifice can lure ${owner(idea.piece.color, student)} ${idea.piece.role} into a ${idea.how}.`;
		case 'trapped':
			return `${capitalize(pieceName(idea.piece, student))} can be trapped.`;
		case 'removal':
			return `Take off the piece that guards ${pieceName(idea.target, student)}.`;
		case 'overload':
			return `${capitalize(pieceName(idea.defender, student))} guards too much.`;
		case 'deflection':
			return `Drive ${pieceName(idea.defender, student)} away from ${pieceName(idea.target, student)}.`;
		case 'intermezzo':
			return `Look for an in-between move before you take on ${idea.square}.`;
		case 'capture':
			return idea.reason?.kind === 'pinned-defender'
				? `${capitalize(pieceName(idea.target, student))} is weaker than it looks: its defender is pinned.`
				: `${capitalize(pieceName(idea.target, student))} is loose.`;
		case 'promotion':
			return 'Your pawn can promote.';
		case 'material':
			return `There is a way to win ${won()}.`;
		case 'quiet':
			return 'Nothing wins material here. Look for a move that improves a piece.';
	}
}
