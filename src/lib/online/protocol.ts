import { isUci } from '#lib/chess/position.ts';
import type { Color, GameResult, Termination, Uci } from '#lib/chess/types.ts';
import { parseTerms, type Terms } from './terms.ts';

/**
 * The messages two players exchange, inside the link's encryption. `hello` carries the
 * protocol version; a peer on another version is refused rather than misread.
 *
 * Lobby: `hello`, then `propose`, `accept` and `decline` on numbered revisions of the terms,
 * `ready` and `unready`, and `start`, which reveals each side's secret for the colour draw.
 * The host proposes odd revisions and the guest even ones, so two proposals never share a
 * number. Once the terms lock, every lobby message but `hello` is rejected.
 *
 * Game: every game message names its game, 0 for the first and one more for each rematch, so
 * a message from an earlier game in the same room is ignored.
 */
export const PROTOCOL_VERSION = 1;

export type JsonObject = { readonly [key: string]: Json };
export type Json = null | boolean | number | string | readonly Json[] | JsonObject;

export interface Profile {
	readonly name: string;
	/** The player's face, opaque to the protocol. */
	readonly face: JsonObject;
}

export interface Revision {
	readonly rev: number;
	readonly terms: Terms;
}

/** A side's readiness: the revision and hash of the terms, and its commitment to its secret. */
export interface ReadyMark {
	readonly rev: number;
	readonly hash: string;
	/** SHA-256 of the secret this side reveals in `start`. */
	readonly commit: string;
}

export type LobbyMessage =
	| {
			readonly type: 'hello';
			readonly v: number;
			readonly app: string;
			readonly profile: Profile;
			/** The terms this side last saw agreed, so a peer who reloaded can catch up. */
			readonly agreed: Revision | null;
			/** This run's readiness, which replaces whatever an earlier run of it said. */
			readonly ready: ReadyMark | null;
	  }
	| { readonly type: 'propose'; readonly rev: number; readonly terms: Terms }
	| { readonly type: 'accept'; readonly rev: number }
	| { readonly type: 'decline'; readonly rev: number }
	| ({ readonly type: 'ready' } & ReadyMark)
	| { readonly type: 'unready' }
	| {
			readonly type: 'start';
			readonly rev: number;
			readonly hash: string;
			readonly secret: string;
	  };

export type GameMessage =
	| {
			readonly type: 'move';
			readonly game: number;
			/** Moves on the board before this one. */
			readonly ply: number;
			readonly uci: Uci;
			/** The mover's time left after the move, increment included; null without a clock. */
			readonly clockMs: number | null;
			readonly thinkMs: number;
			/** Takebacks agreed so far in this game, so a move from before one is recognised. */
			readonly takebacks: number;
	  }
	/** Asks to take back to `to` moves, while `ply` moves are on the board. */
	| { readonly type: 'takeback'; readonly game: number; readonly ply: number; readonly to: number }
	| {
			readonly type: 'takebackAnswer';
			readonly game: number;
			readonly ply: number;
			readonly to: number;
			readonly accept: boolean;
	  }
	| { readonly type: 'draw'; readonly game: number; readonly ply: number }
	| {
			readonly type: 'drawAnswer';
			readonly game: number;
			readonly ply: number;
			readonly accept: boolean;
	  }
	| { readonly type: 'resign'; readonly game: number; readonly ply: number }
	/** Ends a game before both sides have moved. */
	| { readonly type: 'abort'; readonly game: number; readonly ply: number }
	/** `color`'s time ran out with `ply` moves on the board: its own report, or the other side's claim. */
	| { readonly type: 'flag'; readonly game: number; readonly ply: number; readonly color: Color }
	/** Claims the game: the other side has been away for its whole turn too long. */
	| { readonly type: 'abandon'; readonly game: number; readonly ply: number }
	/** Offers the next game, with colours swapped. */
	| { readonly type: 'rematch'; readonly game: number }
	| { readonly type: 'rematchAnswer'; readonly game: number; readonly accept: boolean }
	/**
	 * The two sides could not agree how the game ended, or one side found the other's messages
	 * impossible: the game ends with an error on both sides, whatever result it had.
	 */
	| { readonly type: 'dispute'; readonly game: number; readonly ply: number }
	/** This side's whole game: after a reconnect so the two can reconcile, and once when it ends. */
	| {
			readonly type: 'sync';
			readonly game: number;
			readonly moves: readonly Uci[];
			readonly clocks: readonly number[];
			readonly takebacks: number;
			readonly result: GameResult | null;
	  };

export type Message = LobbyMessage | GameMessage;

export const LOBBY_TYPES: ReadonlySet<string> = new Set([
	'hello',
	'propose',
	'accept',
	'decline',
	'ready',
	'unready',
	'start'
] satisfies LobbyMessage['type'][]);

type Fields = Readonly<Record<string, unknown>>;

const isObject = (v: unknown): v is Fields =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isColor = (v: unknown): v is Color => v === 'white' || v === 'black';
const HEX64 = /^[0-9a-f]{64}$/;

const MAX_NAME = 40;
const MAX_FACE_BYTES = 4096;
const MAX_SECRET = 128;
const MAX_MOVES = 2000;

const TERMINATIONS: Readonly<Record<Termination, true>> = {
	checkmate: true,
	resignation: true,
	timeout: true,
	stalemate: true,
	insufficient: true,
	threefold: true,
	'fifty-move': true,
	agreement: true,
	aborted: true,
	abandoned: true,
	error: true
};

function parseProfile(value: unknown): Profile | undefined {
	if (!isObject(value) || typeof value.name !== 'string' || !isObject(value.face)) return undefined;
	const name = value.name.trim().slice(0, MAX_NAME);
	if (JSON.stringify(value.face).length > MAX_FACE_BYTES) return undefined;
	return { name: name || 'Friend', face: value.face as JsonObject };
}

function parseResult(value: unknown): GameResult | null | undefined {
	if (value === null) return null;
	if (!isObject(value)) return undefined;
	const { winner, termination } = value;
	if (winner !== null && !isColor(winner)) return undefined;
	if (typeof termination !== 'string' || !Object.hasOwn(TERMINATIONS, termination))
		return undefined;
	return { winner, termination: termination as Termination };
}

function parseReady(value: unknown): ReadyMark | undefined {
	if (!isObject(value)) return undefined;
	const { rev, hash, commit } = value;
	return count(rev) &&
		typeof hash === 'string' &&
		HEX64.test(hash) &&
		typeof commit === 'string' &&
		HEX64.test(commit)
		? { rev, hash, commit }
		: undefined;
}

/** A message from the other side, or undefined when it is malformed. */
export function parseMessage(value: unknown): Message | undefined {
	if (!isObject(value)) return undefined;
	const v = value;
	switch (v.type) {
		case 'hello': {
			const profile = parseProfile(v.profile);
			if (!count(v.v) || typeof v.app !== 'string' || !profile) return undefined;
			let agreed: Revision | null = null;
			if (v.agreed !== null) {
				const a = v.agreed as Fields;
				const terms = isObject(a) ? parseTerms(a.terms) : undefined;
				if (!terms || !count(a.rev)) return undefined;
				agreed = { rev: a.rev, terms };
			}
			const ready = v.ready === undefined || v.ready === null ? null : parseReady(v.ready);
			if (ready === undefined) return undefined;
			return { type: 'hello', v: v.v, app: v.app.slice(0, 64), profile, agreed, ready };
		}
		case 'propose': {
			const terms = parseTerms(v.terms);
			return count(v.rev) && terms ? { type: 'propose', rev: v.rev, terms } : undefined;
		}
		case 'accept':
		case 'decline':
			return count(v.rev) ? { type: v.type, rev: v.rev } : undefined;
		case 'ready': {
			const mark = parseReady(v);
			return mark && { type: 'ready', ...mark };
		}
		case 'unready':
			return { type: 'unready' };
		case 'start':
			return count(v.rev) &&
				typeof v.hash === 'string' &&
				HEX64.test(v.hash) &&
				typeof v.secret === 'string' &&
				v.secret.length <= MAX_SECRET
				? { type: 'start', rev: v.rev, hash: v.hash, secret: v.secret }
				: undefined;
	}

	if (!count(v.game)) return undefined;
	const game = v.game;
	switch (v.type) {
		case 'move':
			return count(v.ply) &&
				typeof v.uci === 'string' &&
				isUci(v.uci) &&
				(v.clockMs === null || count(v.clockMs)) &&
				count(v.thinkMs) &&
				count(v.takebacks)
				? {
						type: 'move',
						game,
						ply: v.ply,
						uci: v.uci,
						clockMs: v.clockMs,
						thinkMs: v.thinkMs,
						takebacks: v.takebacks
					}
				: undefined;
		case 'takeback':
			return count(v.ply) && count(v.to) && v.to < v.ply
				? { type: 'takeback', game, ply: v.ply, to: v.to }
				: undefined;
		case 'takebackAnswer':
			return count(v.ply) && count(v.to) && typeof v.accept === 'boolean'
				? { type: 'takebackAnswer', game, ply: v.ply, to: v.to, accept: v.accept }
				: undefined;
		case 'draw':
			return count(v.ply) ? { type: 'draw', game, ply: v.ply } : undefined;
		case 'drawAnswer':
			return count(v.ply) && typeof v.accept === 'boolean'
				? { type: 'drawAnswer', game, ply: v.ply, accept: v.accept }
				: undefined;
		case 'resign':
		case 'abort':
		case 'dispute':
			return count(v.ply) ? { type: v.type, game, ply: v.ply } : undefined;
		case 'rematch':
			return { type: v.type, game };
		case 'rematchAnswer':
			return typeof v.accept === 'boolean'
				? { type: 'rematchAnswer', game, accept: v.accept }
				: undefined;
		case 'flag':
			return count(v.ply) && isColor(v.color)
				? { type: 'flag', game, ply: v.ply, color: v.color }
				: undefined;
		case 'abandon':
			return count(v.ply) ? { type: 'abandon', game, ply: v.ply } : undefined;
		case 'sync': {
			const result = parseResult(v.result);
			if (!Array.isArray(v.moves) || !Array.isArray(v.clocks) || !count(v.takebacks))
				return undefined;
			if (v.moves.length > MAX_MOVES || v.clocks.length > MAX_MOVES || result === undefined)
				return undefined;
			if (!v.moves.every((m) => typeof m === 'string' && isUci(m))) return undefined;
			if (!v.clocks.every(count)) return undefined;
			return {
				type: 'sync',
				game,
				moves: v.moves as Uci[],
				clocks: v.clocks as number[],
				takebacks: v.takebacks,
				result
			};
		}
	}
	return undefined;
}
