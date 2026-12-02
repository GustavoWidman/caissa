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
				profile: { name: 'Ana', face: { hue: 210, eyes: [1, 2] }, rating: 1512 },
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
				type: 'act',
				game: 0,
				pid: 'p1',
				after: 0,
				body: { t: 'move', ply: 0, takebacks: 0, uci: 'e2e4' as Uci, clockMs: 59_000 }
			},
			{
				type: 'entry',
				game: 1,
				entry: {
					seq: 7,
					by: 'guest',
					pid: 'p2',
					after: 6,
					body: { t: 'move', ply: 7, takebacks: 2, uci: 'e7e8q' as Uci, clockMs: null }
				}
			},
			...(
				[
					{ t: 'draw', ply: 30, takebacks: 0 },
					{ t: 'takeback', ply: 6, takebacks: 1, to: 4 },
					{ t: 'answer', of: 12, accept: true },
					{ t: 'resign' },
					{ t: 'abort' },
					{ t: 'flag', ply: 31, takebacks: 0, color: 'black' },
					{ t: 'abandon', ply: 31, takebacks: 0 },
					{ t: 'rematch' },
					{ t: 'void', at: 9 },
					{ t: 'void', at: 9, pid: 'p4' }
				] as const
			).map((body, seq): Message => ({
				type: 'entry',
				game: 0,
				entry: { seq, by: 'host', pid: null, after: null, body }
			})),
			{
				type: 'entries',
				game: 0,
				entries: [
					{ seq: 3, by: 'host', pid: null, after: null, body: { t: 'resign' } },
					{ seq: 4, by: 'guest', pid: 'p4', after: 3, body: { t: 'rematch' } }
				]
			},
			{ type: 'refuse', game: 0, pid: 'p1', reason: 'an illegal move', seq: 4 },
			{ type: 'since', game: 2, seq: 14 },
			{ type: 'dispute', game: 0, at: 9, reason: 'a clock that could not be' },
			{ type: 'dispute', game: 0, at: 9, pid: 'p1', reason: 'a legal move refused' },
			{ type: 'overrule', game: 0, at: 9, seq: 12 },
			{ type: 'overrule', game: 0, at: 9, pid: 'p1', seq: 12 }
		];
		for (const m of messages) expect(roundTrip(m)).toEqual(m);
	});

	it('refuses malformed messages', () => {
		const bad: unknown[] = [
			null,
			[],
			{ type: 'teleport', game: 0 },
			{
				type: 'act',
				game: 0,
				pid: 'p',
				after: 0,
				body: { t: 'move', ply: 0, takebacks: 0, uci: 'e2e9', clockMs: 1 }
			},
			{ type: 'act', game: -1, pid: 'p', after: 0, body: { t: 'resign' } },
			{ type: 'act', game: 0, pid: 'no spaces', after: 0, body: { t: 'resign' } },
			{ type: 'act', game: 0, pid: 'p', after: 0.5, body: { t: 'resign' } },
			{
				type: 'act',
				game: 0,
				pid: 'p',
				after: 0,
				body: { t: 'flag', ply: 4, takebacks: 0, color: 'red' }
			},
			{ type: 'act', game: 0, pid: 'p', after: 0, body: { t: 'teleport' } },
			{
				type: 'entry',
				game: 0,
				entry: { seq: 0, by: 'referee', pid: null, after: null, body: { t: 'resign' } }
			},
			{
				type: 'entry',
				game: 0,
				entry: { seq: 0, by: 'host', pid: 3, after: null, body: { t: 'resign' } }
			},
			{ type: 'since', game: 0, seq: -1 },
			{ type: 'refuse', game: 0, pid: 'p1', reason: 'no' },
			{ type: 'entries', game: 0, entries: [] },
			{
				type: 'entries',
				game: 0,
				entries: Array.from({ length: 25 }, (_, seq) => ({
					seq,
					by: 'host',
					pid: null,
					after: null,
					body: { t: 'resign' }
				}))
			},
			{ type: 'dispute', game: 0, at: 1, pid: 'no spaces', reason: 'x' },
			{ type: 'overrule', game: 0, at: 1 },
			{ type: 'ready', rev: 1, hash: 'nothex', commit: 'b'.repeat(64) },
			{ type: 'start', rev: 1, hash: 'a'.repeat(64), secret: 'x'.repeat(500) },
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

	it('keeps a rating only when it is a plausible one', () => {
		const rated = (rating: unknown) =>
			parseMessage({
				type: 'hello',
				v: 1,
				app: '1',
				profile: { name: 'Ana', face: {}, rating },
				agreed: null
			});
		expect(rated(1511.6)).toMatchObject({ profile: { rating: 1512 } });
		for (const bad of [-1, 9000, NaN, '1500', null])
			expect(rated(bad)).not.toHaveProperty('profile.rating');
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
