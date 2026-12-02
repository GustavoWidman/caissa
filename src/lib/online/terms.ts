import type { ByColor, Color } from '#lib/chess/types.ts';
import { ASSIST_KEYS, type Assists, type TimeControl } from '#lib/store/index.ts';
import { sha256, sha256Hex, utf8 } from './bytes.ts';
import type { Role } from './crypto.ts';

/**
 * What both players agree on before the first move. Aids belong to a player, not a colour,
 * so they hold whichever colour the draw gives. Each device runs only its own player's aids.
 * Takebacks on means that player may ask for one, which the other answers.
 */
export interface Terms {
	/** The host's colour, or random for a draw from both sides' commitments. */
	readonly hostColor: Color | 'random';
	readonly clock: TimeControl | null;
	readonly aids: Readonly<Record<Role, Assists>>;
}

export const NO_AIDS: Assists = Object.fromEntries(
	ASSIST_KEYS.map((key) => [key, false])
) as Assists;

export function openingTerms(aids: Assists = NO_AIDS): Terms {
	return { hostColor: 'random', clock: null, aids: { host: aids, guest: aids } };
}

/** The longest base time and increment a custom clock may have. */
export const MAX_BASE_MS = 3 * 60 * 60 * 1000;
export const MAX_INCREMENT_MS = 3 * 60 * 1000;

/**
 * The terms as JSON with a fixed key order, so both sides hash the same text for the same
 * terms whatever order their objects were built in.
 */
export function canonicalTerms(terms: Terms): string {
	const aids = (a: Assists) => ASSIST_KEYS.map((key) => [key, a[key]]);
	return JSON.stringify([
		terms.hostColor,
		terms.clock && [terms.clock.initialMs, terms.clock.incrementMs],
		aids(terms.aids.host),
		aids(terms.aids.guest)
	]);
}

export const termsHash = (terms: Terms): string => sha256Hex(canonicalTerms(terms));

export function sameTerms(a: Terms, b: Terms): boolean {
	return canonicalTerms(a) === canonicalTerms(b);
}

/** A commitment to a secret: its SHA-256, in hex. */
export const commitmentOf = (secret: string): string => sha256Hex(secret);

/**
 * The host's colour for the agreed terms and both revealed secrets. A random side is the low
 * bit of the hash of both secrets, which neither side could steer alone: each committed to
 * its secret before seeing the other's.
 */
export function drawHostColor(terms: Terms, hostSecret: string, guestSecret: string): Color {
	if (terms.hostColor !== 'random') return terms.hostColor;
	const bit = sha256(utf8.encode(`${hostSecret}:${guestSecret}`))[0]! & 1;
	return bit ? 'white' : 'black';
}

/** Each role's colour once the host's is known. */
export function colorsOf(hostColor: Color): Readonly<Record<Role, Color>> {
	return { host: hostColor, guest: hostColor === 'white' ? 'black' : 'white' };
}

/** Each colour's aids under the terms, once colours are known. */
export function aidsByColor(terms: Terms, hostColor: Color): ByColor<Assists> {
	return hostColor === 'white'
		? { white: terms.aids.host, black: terms.aids.guest }
		: { white: terms.aids.guest, black: terms.aids.host };
}

type Fields = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Fields =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

function parseAids(value: unknown): Assists | undefined {
	if (!isObject(value)) return undefined;
	const out: Record<string, boolean> = {};
	for (const key of ASSIST_KEYS) {
		if (typeof value[key] !== 'boolean') return undefined;
		out[key] = value[key];
	}
	return out as Assists;
}

function parseClock(value: unknown): TimeControl | null | undefined {
	if (value === null) return null;
	if (!isObject(value)) return undefined;
	const { initialMs, incrementMs } = value;
	if (!Number.isSafeInteger(initialMs) || !Number.isSafeInteger(incrementMs)) return undefined;
	const base = initialMs as number;
	const inc = incrementMs as number;
	if (base <= 0 || base > MAX_BASE_MS || inc < 0 || inc > MAX_INCREMENT_MS) return undefined;
	return { initialMs: base, incrementMs: inc };
}

/** Terms from the other side, or undefined when they are malformed or out of range. */
export function parseTerms(value: unknown): Terms | undefined {
	if (!isObject(value) || !isObject(value.aids)) return undefined;
	const { hostColor } = value;
	if (hostColor !== 'white' && hostColor !== 'black' && hostColor !== 'random') return undefined;
	const clock = parseClock(value.clock);
	const host = parseAids(value.aids.host);
	const guest = parseAids(value.aids.guest);
	if (clock === undefined || !host || !guest) return undefined;
	return { hostColor, clock, aids: { host, guest } };
}
