import { isUci } from '#lib/chess/position.ts';
import type { Color } from '#lib/chess/types.ts';
import type { Role } from './crypto.ts';
import type { Body, Entry } from './log.ts';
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
 * Game: the host keeps each game's log (see `log.ts`) and sends every entry it appends as an
 * `entry`. The guest proposes its acts with `act`, each with an id of its own, which the host
 * either appends or answers with `refuse`. A guest that may have missed entries, as after a
 * reload on either side, asks for those after the ones it has with `since`. A guest that finds
 * an entry it cannot stand behind ends the game with an error and says so with `dispute`. Every
 * game message names its game, 0 for the first and one more for each rematch.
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
	| { readonly type: 'entry'; readonly game: number; readonly entry: Entry }
	| {
			readonly type: 'refuse';
			readonly game: number;
			readonly pid: string;
			readonly reason: string;
	  }
	| {
			readonly type: 'act';
			readonly game: number;
			readonly pid: string;
			/** How many entries of the game's log the guest had when it made the proposal. */
			readonly after: number;
			readonly body: Body;
	  }
	/** Asks for the entries of the game's log from `seq` on. */
	| { readonly type: 'since'; readonly game: number; readonly seq: number }
	/** The guest's refusal of entry `at`, which ended the game with an error on its side. */
	| {
			readonly type: 'dispute';
			readonly game: number;
			readonly at: number;
			readonly reason: string;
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

const PID = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_REASON = 200;

function parseProfile(value: unknown): Profile | undefined {
	if (!isObject(value) || typeof value.name !== 'string' || !isObject(value.face)) return undefined;
	const name = value.name.trim().slice(0, MAX_NAME);
	if (JSON.stringify(value.face).length > MAX_FACE_BYTES) return undefined;
	return { name: name || 'Friend', face: value.face as JsonObject };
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
		case 'entry': {
			const entry = parseEntry(v.entry);
			return entry && { type: 'entry', game, entry };
		}
		case 'refuse':
			return typeof v.pid === 'string' && PID.test(v.pid) && typeof v.reason === 'string'
				? { type: 'refuse', game, pid: v.pid, reason: v.reason.slice(0, MAX_REASON) }
				: undefined;
		case 'act': {
			const body = parseBody(v.body);
			return body && typeof v.pid === 'string' && PID.test(v.pid) && count(v.after)
				? { type: 'act', game, pid: v.pid, after: v.after, body }
				: undefined;
		}
		case 'since':
			return count(v.seq) ? { type: 'since', game, seq: v.seq } : undefined;
		case 'dispute':
			return count(v.at) && typeof v.reason === 'string'
				? { type: 'dispute', game, at: v.at, reason: v.reason.slice(0, MAX_REASON) }
				: undefined;
	}
	return undefined;
}

const isRole = (v: unknown): v is Role => v === 'host' || v === 'guest';

/** One entry of a game's log, or undefined when it is malformed. */
export function parseEntry(value: unknown): Entry | undefined {
	if (!isObject(value)) return undefined;
	const { seq, by, pid, after } = value;
	const body = parseBody(value.body);
	if (!body || !count(seq) || !isRole(by)) return undefined;
	if (pid !== null && (typeof pid !== 'string' || !PID.test(pid))) return undefined;
	if (after !== null && !count(after)) return undefined;
	return { seq, by, pid, after, body };
}

/** What an entry or a proposal does, or undefined when it is malformed. */
export function parseBody(value: unknown): Body | undefined {
	if (!isObject(value)) return undefined;
	const v = value;
	const spot = count(v.ply) && count(v.takebacks) ? { ply: v.ply, takebacks: v.takebacks } : null;
	switch (v.t) {
		case 'move':
			return spot &&
				typeof v.uci === 'string' &&
				isUci(v.uci) &&
				(v.clockMs === null || count(v.clockMs))
				? { t: 'move', ...spot, uci: v.uci, clockMs: v.clockMs }
				: undefined;
		case 'draw':
		case 'abandon':
			return spot ? { t: v.t, ...spot } : undefined;
		case 'takeback':
			return spot && count(v.to) ? { t: 'takeback', ...spot, to: v.to } : undefined;
		case 'answer':
			return count(v.of) && typeof v.accept === 'boolean'
				? { t: 'answer', of: v.of, accept: v.accept }
				: undefined;
		case 'resign':
		case 'abort':
		case 'rematch':
			return { t: v.t };
		case 'flag':
			return spot && isColor(v.color) ? { t: 'flag', ...spot, color: v.color } : undefined;
		case 'void':
			return count(v.at) ? { t: 'void', at: v.at } : undefined;
	}
	return undefined;
}
