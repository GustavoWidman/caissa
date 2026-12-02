import { describe, expect, it } from 'vitest';
import type { Uci } from '#lib/chess/types.ts';
import { PROTOCOL_VERSION, parseMessage, type Message } from './protocol.ts';
import { MAX_BASE_MS, canonicalTerms, openingTerms, parseTerms, termsHash } from './terms.ts';

const roundTrip = (m: Message) => parseMessage(JSON.parse(JSON.stringify(m)));

describe('protocol', () => {
	it('reads back every message it writes', () => {
		const messages: Message[] = [
			{
				type: 'hello',
				v: PROTOCOL_VERSION,
				app: '0.21.0',
				profile: { name: 'Ana', face: { hue: 210, eyes: [1, 2] } },
				agreed: { rev: 3, terms: openingTerms() },
				ready: { rev: 3, hash: 'a'.repeat(64), commit: 'b'.repeat(64) }
			},
			{
				type: 'propose',
				rev: 4,
				terms: { ...openingTerms(), clock: { initialMs: 60_000, incrementMs: 1_000 } }
			},
			{ type: 'accept', rev: 4 },
			{ type: 'decline', rev: 5 },
			{ type: 'ready', rev: 4, hash: 'a'.repeat(64), commit: 'b'.repeat(64) },
			{ type: 'unready' },
			{ type: 'start', rev: 4, hash: 'a'.repeat(64), secret: 'xyz' },
			{
				type: 'move',
				game: 0,
				ply: 0,
				uci: 'e2e4' as Uci,
				clockMs: 59_000,
				thinkMs: 1_200,
				takebacks: 0
			},
			{
				type: 'move',
				game: 1,
				ply: 7,
				uci: 'e7e8q' as Uci,
				clockMs: null,
				thinkMs: 0,
				takebacks: 2
			},
			{ type: 'takeback', game: 0, ply: 6, to: 4 },
			{ type: 'takebackAnswer', game: 0, ply: 6, to: 4, accept: true },
			{ type: 'draw', game: 0, ply: 30 },
			{ type: 'drawAnswer', game: 0, ply: 30, accept: false },
			{ type: 'resign', game: 0, ply: 12 },
			{ type: 'abort', game: 0, ply: 1 },
			{ type: 'flag', game: 0, ply: 31, color: 'black' },
			{ type: 'abandon', game: 0, ply: 31 },
			{ type: 'dispute', game: 0, ply: 31 },
			{ type: 'rematch', game: 0 },
			{ type: 'rematchAnswer', game: 0, accept: true },
			{
				type: 'sync',
				game: 0,
				moves: ['e2e4', 'e7e5'] as Uci[],
				clocks: [60_000, 60_000],
				takebacks: 0,
				result: { winner: 'white', termination: 'checkmate' }
			}
		];
		for (const m of messages) expect(roundTrip(m)).toEqual(m);
	});

	it('refuses malformed messages', () => {
		const bad: unknown[] = [
			null,
			[],
			{ type: 'teleport', game: 0 },
			{ type: 'move', game: 0, ply: 0, uci: 'e2e9', clockMs: 1, thinkMs: 0, takebacks: 0 },
			{ type: 'move', game: -1, ply: 0, uci: 'e2e4', clockMs: 1, thinkMs: 0, takebacks: 0 },
			{ type: 'move', game: 0, ply: 0.5, uci: 'e2e4', clockMs: 1, thinkMs: 0, takebacks: 0 },
			{ type: 'takeback', game: 0, ply: 4, to: 4 },
			{ type: 'flag', game: 0, ply: 4, color: 'red' },
			{ type: 'ready', rev: 1, hash: 'nothex', commit: 'b'.repeat(64) },
			{ type: 'start', rev: 1, hash: 'a'.repeat(64), secret: 'x'.repeat(500) },
			{ type: 'sync', game: 0, moves: ['e2e4'], clocks: [-1], takebacks: 0, result: null },
			{
				type: 'sync',
				game: 0,
				moves: [],
				clocks: [],
				takebacks: 0,
				result: { winner: null, termination: 'boredom' }
			},
			{ type: 'hello', v: 1, app: '1', profile: { name: 'A', face: 'smile' }, agreed: null },
			{
				type: 'hello',
				v: 1,
				app: '1',
				profile: { name: 'A', face: { big: 'x'.repeat(5000) } },
				agreed: null
			}
		];
		for (const m of bad) expect(parseMessage(m)).toBeUndefined();
	});

	it('trims a long or empty name', () => {
		const hello = (name: string) =>
			parseMessage({ type: 'hello', v: 1, app: '1', profile: { name, face: {} }, agreed: null });
		expect(hello('  ')).toMatchObject({ profile: { name: 'Friend' } });
		expect(hello('x'.repeat(100))).toMatchObject({ profile: { name: 'x'.repeat(40) } });
	});
});

describe('terms', () => {
	it('hashes the same terms the same whatever their key order', () => {
		const terms = openingTerms();
		const shuffled = JSON.parse(
			JSON.stringify({ aids: terms.aids, clock: null, hostColor: 'random' })
		);
		expect(termsHash(parseTerms(shuffled)!)).toBe(termsHash(terms));
		expect(termsHash({ ...terms, hostColor: 'white' })).not.toBe(termsHash(terms));
		expect(
			canonicalTerms({
				...terms,
				aids: { host: terms.aids.host, guest: { ...terms.aids.guest, coach: true } }
			})
		).not.toBe(canonicalTerms(terms));
	});

	it('refuses clocks out of range and incomplete aids', () => {
		const terms = openingTerms();
		expect(parseTerms({ ...terms, clock: { initialMs: 0, incrementMs: 0 } })).toBeUndefined();
		expect(
			parseTerms({ ...terms, clock: { initialMs: MAX_BASE_MS + 1, incrementMs: 0 } })
		).toBeUndefined();
		expect(parseTerms({ ...terms, clock: { initialMs: 60_000, incrementMs: -1 } })).toBeUndefined();
		const { coach: _, ...partial } = terms.aids.host;
		expect(
			parseTerms({ ...terms, aids: { host: partial, guest: terms.aids.guest } })
		).toBeUndefined();
		expect(parseTerms({ ...terms, clock: { initialMs: 180_000, incrementMs: 2_000 } })).toEqual({
			...terms,
			clock: { initialMs: 180_000, incrementMs: 2_000 }
		});
	});
});
