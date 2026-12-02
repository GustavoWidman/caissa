import { legalMoves, outcomeOf, play, positionOf, turnOf } from '#lib/chess/position.ts';
import type { Color, Fen, GameResult, Uci } from '#lib/chess/types.ts';
import type { TimeControl } from '#lib/store/index.ts';
import type { Role } from './crypto.ts';

/**
 * The log of one game: every move and every other act that changes the game, in the order the
 * host put them. Both sides keep the same log, and the game, its moves, clocks, takebacks and
 * result, is a pure function of it: `fold` here. Nothing about a game is settled anywhere else.
 *
 * The host appends its own acts directly, and the guest's as they arrive. Every entry is
 * checked against the log before it, on both sides, by the rules below; what each side checks
 * beyond them, against its own clock and its own absences, is the match's business.
 *
 * Acts made at a point of the game name it, the moves on the board and the takebacks agreed so
 * far, so that an act that crossed a change on the way is refused rather than moved elsewhere.
 * An offer or a request stands until it is answered, or until the side it was made to moves.
 */

/** Where in a game an act was made: the moves on the board, and the takebacks agreed before them. */
export interface Spot {
	readonly ply: number;
	readonly takebacks: number;
}

export type Body =
	/** `clockMs` is the mover's time left after the move, increment included; null without a clock. */
	| ({ readonly t: 'move'; readonly uci: Uci; readonly clockMs: number | null } & Spot)
	/** Offers a draw, or takes the other side's standing offer. */
	| ({ readonly t: 'draw' } & Spot)
	/** Asks to take the game back to `to` moves, before this side's last move. */
	| ({ readonly t: 'takeback'; readonly to: number } & Spot)
	/** Answers the standing offer or request made in entry `of`. */
	| { readonly t: 'answer'; readonly of: number; readonly accept: boolean }
	| { readonly t: 'resign' }
	/** Ends the game before both sides have moved. */
	| { readonly t: 'abort' }
	/** `color`'s time ran out: that side's own word, or the other side's claim. */
	| ({ readonly t: 'flag'; readonly color: Color } & Spot)
	/** Claims the game: the other side stayed away through its own turn. */
	| ({ readonly t: 'abandon' } & Spot)
	/** Offers the next game, or takes the other side's offer of it. */
	| { readonly t: 'rematch' }
	/**
	 * The guest's dispute, which ends the game with an error, as it stood before entry `at`. With
	 * no `pid`, it disputes entry `at`, which its own clock or absences did not bear out. With
	 * one, it disputes what became of its proposal `pid`, which the host refused though the
	 * rules allowed it, or left unanswered, when the log was `at` entries long.
	 */
	| { readonly t: 'void'; readonly at: number; readonly pid?: string };

export type Kind = Body['t'];

export interface Entry {
	/** The entry's place in the log, from 0. */
	readonly seq: number;
	readonly by: Role;
	/** The guest's id for the proposal the entry carries; null on the host's own, and on a void. */
	readonly pid: string | null;
	/** On a guest's proposal, how many entries the guest had when it made it; null otherwise. */
	readonly after: number | null;
	readonly body: Body;
}

/** What the terms fix for a game. */
export interface Rules {
	readonly startFen: Fen;
	readonly clock: TimeControl | null;
	readonly colors: Readonly<Record<Role, Color>>;
	/** Whether each player may ask for a takeback. */
	readonly takebacks: Readonly<Record<Role, boolean>>;
}

/** An offer or a request that stands: its entry, its maker, and the moves on the board then. */
export interface Standing {
	readonly seq: number;
	readonly by: Role;
	readonly ply: number;
}

export interface GameState {
	readonly moves: readonly Uci[];
	/** The time each mover had left after each move; empty without a clock. */
	readonly clocks: readonly number[];
	/** Every position: index 0 is the start. */
	readonly fens: readonly Fen[];
	readonly takebacks: number;
	readonly result: GameResult | null;
	/** The entry that ended the game. */
	readonly endedAt: number | null;
	readonly draw: Standing | null;
	readonly takeback: (Standing & { readonly to: number }) | null;
	readonly rematch: Standing | null;
	/** Both sides took the next game. */
	readonly next: boolean;
	/** Entries applied. */
	readonly length: number;
}

const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');

export function initial(rules: Rules): GameState {
	return {
		moves: [],
		clocks: [],
		fens: [rules.startFen],
		takebacks: 0,
		result: null,
		endedAt: null,
		draw: null,
		takeback: null,
		rematch: null,
		next: false,
		length: 0
	};
}

/** The colour that moves after `index` moves. */
export function moverAt(rules: Rules, index: number): Color {
	const first = turnOf(rules.startFen);
	return index % 2 === 0 ? first : other(first);
}

/** The role to move. */
export function roleToMove(state: GameState, rules: Rules): Role {
	return rules.colors.host === moverAt(rules, state.moves.length) ? 'host' : 'guest';
}

/** `color`'s time left after its last move, or its starting time; 0 without a clock. */
export function banked(state: GameState, rules: Rules, color: Color): number {
	for (let i = state.moves.length - 1; i >= 0; i--)
		if (moverAt(rules, i) === color) return state.clocks[i] ?? 0;
	return rules.clock?.initialMs ?? 0;
}

/** The result of `color`'s time running out in the last position: a win for the other side if it can mate. */
function timeout(state: GameState, color: Color): GameResult {
	const canWin = !positionOf(state.fens.at(-1)!).hasInsufficientMaterial(other(color));
	return { winner: canWin ? other(color) : null, termination: 'timeout' };
}

const atSpot = (state: GameState, spot: Spot) =>
	spot.ply === state.moves.length && spot.takebacks === state.takebacks;

/**
 * The state after `by` does `body`, or why the rules refuse it. Every side applies the same
 * rules to the same log, so both reach the same state. `void` needs the log and goes through
 * `advance`.
 */
export function step(state: GameState, by: Role, body: Body, rules: Rules): GameState | string {
	const next = { ...state, length: state.length + 1 };
	const end = (result: GameResult): GameState => ({
		...next,
		result,
		endedAt: state.length,
		draw: null,
		takeback: null
	});
	const color = rules.colors[by];

	if (state.next) return 'the next game has begun';
	if (state.result) {
		if (body.t === 'rematch') {
			if (state.rematch?.by === by) return 'the next game is offered already';
			if (state.rematch) return { ...next, rematch: null, next: true };
			return { ...next, rematch: { seq: state.length, by, ply: state.moves.length } };
		}
		if (body.t === 'answer' && state.rematch && state.rematch.seq === body.of) {
			if (state.rematch.by === by) return 'an answer to its own offer';
			return body.accept ? { ...next, rematch: null, next: true } : { ...next, rematch: null };
		}
		return 'the game is over';
	}

	switch (body.t) {
		case 'move': {
			if (moverAt(rules, state.moves.length) !== color) return 'a move out of turn';
			if (!atSpot(state, body)) return 'a move made elsewhere in the game';
			const fen = state.fens.at(-1)!;
			if (!legalMoves(fen).includes(body.uci)) return 'an illegal move';
			let clocks = state.clocks;
			if (rules.clock) {
				const { initialMs, incrementMs } = rules.clock;
				const ceiling = banked(state, rules, color) + incrementMs;
				const ms = body.clockMs;
				const possible = state.moves.length < 2 ? ms === initialMs : ms !== null && ms <= ceiling;
				if (ms === null || !possible) return 'a clock that could not be';
				clocks = [...clocks, ms];
			} else if (body.clockMs !== null) return 'a clock in a game without one';
			const fens = [...state.fens, play(fen, body.uci)];
			const moved: GameState = {
				...next,
				moves: [...state.moves, body.uci],
				clocks,
				fens,
				// Whatever the other side offered or asked lapses with this side's move.
				draw: state.draw?.by === by ? state.draw : null,
				takeback: state.takeback?.by === by ? state.takeback : null
			};
			const outcome = outcomeOf(fens);
			return outcome
				? { ...moved, result: outcome, endedAt: state.length, draw: null, takeback: null }
				: moved;
		}
		case 'draw':
			if (!atSpot(state, body)) return 'an offer made elsewhere in the game';
			if (state.draw && state.draw.by !== by)
				return end({ winner: null, termination: 'agreement' });
			return { ...next, draw: { seq: state.length, by, ply: state.moves.length } };
		case 'takeback': {
			if (!rules.takebacks[by]) return 'a takeback the terms do not allow';
			if (!atSpot(state, body)) return 'a request made elsewhere in the game';
			let last = -1;
			for (let i = state.moves.length - 1; i >= 0 && last < 0; i--)
				if (moverAt(rules, i) === color) last = i;
			if (last < 0 || body.to !== last || last < state.moves.length - 2)
				return 'a takeback of anything but the last move of its own';
			return {
				...next,
				takeback: { seq: state.length, by, ply: state.moves.length, to: body.to }
			};
		}
		case 'answer': {
			const { draw, takeback } = state;
			if (draw?.seq === body.of && draw.by !== by)
				return body.accept
					? end({ winner: null, termination: 'agreement' })
					: { ...next, draw: null };
			if (takeback?.seq === body.of && takeback.by !== by) {
				if (!body.accept) return { ...next, takeback: null };
				const { to } = takeback;
				return {
					...next,
					moves: state.moves.slice(0, to),
					clocks: state.clocks.slice(0, to),
					fens: state.fens.slice(0, to + 1),
					takebacks: state.takebacks + 1,
					draw: null,
					takeback: null
				};
			}
			return 'an answer to nothing that stands';
		}
		case 'resign':
			return end({ winner: other(color), termination: 'resignation' });
		case 'abort':
			if (state.moves.length >= 2) return 'an abort once both sides have moved';
			return end({ winner: null, termination: 'aborted' });
		case 'flag':
			if (!rules.clock) return 'a flag in a game without a clock';
			if (!atSpot(state, body)) return 'a flag elsewhere in the game';
			if (state.moves.length < 2 || moverAt(rules, state.moves.length) !== body.color)
				return 'a flag on a clock that is not running';
			return end(timeout(state, body.color));
		case 'abandon':
			if (!atSpot(state, body)) return 'a claim elsewhere in the game';
			if (moverAt(rules, state.moves.length) === color) return 'a claim on its own turn';
			return end({ winner: color, termination: 'abandoned' });
		case 'rematch':
			return 'a rematch before the game is over';
		case 'void':
			return 'a dispute outside the log';
	}
}

/**
 * Whether the guest may void the game at `at`, by a dispute that names proposal `pid` or none.
 * Only what the guest has not built on: it saw every entry before an act of its own in the log.
 * Of the entries, only those whose standing hangs on time the guest saw: the last move on the
 * board, whose time either side may have stretched, and the host's claim on the guest's time or
 * absence. Once the game is over, only the host's entry that ended it. A proposal the host
 * refused or never answered is disputed where the log stood then, while the game was on.
 */
function voidable(
	log: readonly Entry[],
	state: GameState,
	rules: Rules,
	body: Extract<Body, { t: 'void' }>
): string | null {
	const { at, pid } = body;
	if (at > log.length) return 'a dispute of no entry';
	const built = pid === undefined ? at + 1 : at;
	if (log.some((e) => e.seq >= built && e.by === 'guest'))
		return 'a dispute of an entry the guest built on';
	if (pid !== undefined) {
		if (log.some((e) => e.pid === pid)) return 'a dispute of a proposal the log took';
		const then = fold(log.slice(0, at), rules);
		if (typeof then === 'string') return then;
		return then.result === null ? null : 'a dispute of a game already over';
	}
	const target = log[at];
	if (!target) return 'a dispute of no entry';
	const { body: b } = target;
	const lastMove =
		b.t === 'move' &&
		rules.clock !== null &&
		b.ply >= 2 &&
		b.ply === state.moves.length - 1 &&
		b.takebacks === state.takebacks;
	const claim =
		target.by === 'host' &&
		(b.t === 'abandon' || (b.t === 'flag' && b.color === rules.colors.guest));
	if (state.result === null)
		return lastMove ? null : 'a dispute of an entry that does not hang on the guest’s time';
	return state.endedAt === at && target.by === 'host' && (lastMove || claim)
		? null
		: 'a dispute of a game already over';
}

/** The state after `entry`, which follows `log`, or why the rules refuse it. */
export function advance(
	log: readonly Entry[],
	state: GameState,
	entry: Entry,
	rules: Rules
): GameState | string {
	if (entry.seq !== log.length) return 'an entry out of place';
	// The guest's proposals carry its id for them and the entries it had; nothing else does.
	const proposed = entry.by === 'guest' && entry.body.t !== 'void';
	if (
		proposed !== (entry.pid !== null && entry.after !== null) ||
		(entry.pid === null) !== (entry.after === null)
	)
		return 'an entry with the wrong author’s marks';
	if (entry.after !== null && entry.after > log.length) return 'an entry from the future';
	// The next game is the guest's to take only once it has the end of this one.
	const { body } = entry;
	const rematch = body.t === 'rematch' || (body.t === 'answer' && state.rematch?.seq === body.of);
	if (rematch && entry.after !== null && state.endedAt !== null && entry.after <= state.endedAt)
		return 'a rematch made before the end of the game reached the guest';
	if (entry.body.t !== 'void') return step(state, entry.by, entry.body, rules);
	if (entry.by !== 'guest' || state.next) return 'a dispute out of place';
	const why = voidable(log, state, rules, entry.body);
	if (why) return why;
	const before = fold(log.slice(0, entry.body.at), rules);
	if (typeof before === 'string') return before;
	return {
		...before,
		result: { winner: null, termination: 'error' },
		endedAt: log.length,
		draw: null,
		takeback: null,
		rematch: null,
		length: log.length + 1
	};
}

/** The game a whole log makes, or why it breaks the rules. */
export function fold(log: readonly Entry[], rules: Rules): GameState | string {
	let state = initial(rules);
	for (let i = 0; i < log.length; i++) {
		const next = advance(log.slice(0, i), state, log[i]!, rules);
		if (typeof next === 'string') return `entry ${i}: ${next}`;
		state = next;
	}
	return state;
}
