import { describe, expect, it } from 'vitest';
import { fromBase64Url, hkdfSha256, hmacSha256, toBase64Url, utf8 } from '#lib/online/bytes.ts';
import { game } from '#lib/store/fixtures.ts';
import type { RecordKey } from '#lib/store/index.ts';
import { deriveKeys, keyIn, nameOf, syncLink } from './keys.ts';
import { open, seal } from './seal.ts';

const KEY = toBase64Url(Uint8Array.from({ length: 32 }, (_, i) => i));
const hkdf = (info: string, length: number) =>
	hkdfSha256(fromBase64Url(KEY)!, new Uint8Array(0), utf8.encode(info), length);

describe('the account’s keys', () => {
	it('derive from the sync key with HKDF-SHA-256 under the design’s info strings', async () => {
		const keys = await deriveKeys(KEY);
		expect(keys.id).toBe(toBase64Url(hkdf('caissa sync id', 16)));
		expect(keys.auth).toBe(toBase64Url(hkdf('caissa sync auth', 32)));
		expect(keys.id).toHaveLength(22);
		expect(keys.auth).toHaveLength(43);
	});

	it('name a record by 16 bytes of HMAC of its kind and id under the name key', async () => {
		const keys = await deriveKeys(KEY);
		const mac = hmacSha256(hkdf('caissa sync name', 32), utf8.encode('game:g1'));
		expect(await nameOf(keys, 'game:g1' as RecordKey)).toBe(toBase64Url(mac.slice(0, 16)));
	});

	it('travel in a link, and are read back from it or from the key alone', () => {
		const link = syncLink('https://caissa.test', KEY);
		expect(link).toBe(`https://caissa.test/account/link#${KEY}`);
		expect(keyIn(link)).toBe(KEY);
		expect(keyIn(`  ${KEY}\n`)).toBe(KEY);
		expect(keyIn(KEY.slice(1))).toBeUndefined();
		expect(keyIn('https://caissa.test/account/link#')).toBeUndefined();
		expect(keyIn('hello')).toBeUndefined();
	});

	it('refuse a key that is not 32 bytes of base64url', async () => {
		await expect(deriveKeys(KEY.slice(1))).rejects.toThrow();
		await expect(deriveKeys(`${KEY}=`)).rejects.toThrow();
	});
});

describe('a sealed record', () => {
	const record = { kind: 'game', value: game({ id: 'g1' }) } as const;

	it('pads its plaintext to a multiple of 512 bytes', async () => {
		const keys = await deriveKeys(KEY);
		const name = await nameOf(keys, 'game:g1' as RecordKey);
		const longer = { kind: 'game', value: game({ id: 'g1', hints: 12, takebacks: 3 }) } as const;
		const sizes = [record, longer].map(async (r) => (await seal(keys, name, 1, r)).length);
		// The nonce, then the padded plaintext, then the tag.
		expect(await Promise.all(sizes)).toEqual([12 + 1024 + 16, 12 + 1024 + 16]);
	});

	it('opens only under its own name and rev', async () => {
		const keys = await deriveKeys(KEY);
		const name = await nameOf(keys, 'game:g1' as RecordKey);
		const other = await nameOf(keys, 'game:g2' as RecordKey);
		const blob = await seal(keys, name, 3, record);
		expect(await open(keys, name, 3, blob)).toEqual({ kind: 'record', key: 'game:g1', record });
		expect(await open(keys, name, 4, blob)).toEqual({ kind: 'unreadable' });
		expect(await open(keys, other, 3, blob)).toEqual({ kind: 'unreadable' });
	});

	it('does not open under a name its record does not stand for', async () => {
		const keys = await deriveKeys(KEY);
		const other = await nameOf(keys, 'game:g2' as RecordKey);
		const blob = await seal(keys, other, 1, record);
		expect(await open(keys, other, 1, blob)).toEqual({ kind: 'unreadable' });
	});

	it('waits when a newer schema wrote it', async () => {
		const keys = await deriveKeys(KEY);
		const name = await nameOf(keys, 'game:g1' as RecordKey);
		const blob = await seal(keys, name, 1, record, 2);
		expect(await open(keys, name, 1, blob, 1)).toEqual({ kind: 'newer' });
		expect((await open(keys, name, 1, blob, 2)).kind).toBe('record');
	});
});
