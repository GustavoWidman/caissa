import { describe, expect, it } from 'vitest';
import {
	fromBase64Url,
	hkdfSha256,
	hmacSha256,
	randomBytes,
	sha256,
	toBase64Url,
	toHex,
	utf8
} from './bytes.ts';
import {
	REPLAY_WINDOW,
	createCipher,
	inviteUrl,
	newInvite,
	parseInvite,
	relayProtocols,
	relayToken,
	relayUrl,
	roomOf,
	type Invite
} from './crypto.ts';

const pair = async (invite: Invite = newInvite()) => ({
	host: await createCipher({ invite, role: 'host' }),
	guest: await createCipher({ invite, role: 'guest' })
});

const text = (bytes: Uint8Array | undefined) =>
	bytes === undefined ? undefined : new TextDecoder().decode(bytes);

describe('bytes', () => {
	it('round-trips URL-safe base64 and refuses anything else', () => {
		for (const length of [0, 1, 2, 3, 31, 32, 33]) {
			const bytes = randomBytes(length);
			const text = toBase64Url(bytes);
			expect(text).toMatch(/^[A-Za-z0-9_-]*$/);
			expect(fromBase64Url(text)).toEqual(bytes);
		}
		expect(fromBase64Url('a+b/')).toBeUndefined();
		expect(fromBase64Url('abcde')).toBeUndefined();
	});

	it('hashes with SHA-256 exactly as WebCrypto does', async () => {
		expect(toHex(sha256(utf8.encode('abc')))).toBe(
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		);
		for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 1000]) {
			const data = randomBytes(length);
			const reference = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
			expect(sha256(data)).toEqual(reference);
		}
	});

	it('derives HMAC and HKDF exactly as WebCrypto does', async () => {
		for (const length of [1, 16, 64, 100]) {
			const key = randomBytes(length);
			const data = randomBytes(37);
			const hmac = { name: 'HMAC', hash: 'SHA-256' };
			const k = await crypto.subtle.importKey('raw', key, hmac, false, ['sign']);
			const reference = new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
			expect(hmacSha256(key, data)).toEqual(reference);
		}
		const ikm = randomBytes(32);
		const salt = utf8.encode('salt');
		const info = utf8.encode('info');
		const master = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
		const bits = await crypto.subtle.deriveBits(
			{ name: 'HKDF', hash: 'SHA-256', salt, info },
			master,
			128
		);
		expect(hkdfSha256(ikm, salt, info, 16)).toEqual(new Uint8Array(bits));
	});
});

describe('invites', () => {
	it('puts the room in the path and the key in the fragment', () => {
		const invite = newInvite();
		const url = inviteUrl('https://caissa.example.com/play', invite);
		expect(url).toBe(`https://caissa.example.com/p/${invite.room}#${invite.key}`);
		expect(parseInvite(url)).toEqual(invite);
		expect(fromBase64Url(invite.key)).toHaveLength(32);
	});

	it('refuses links without a 32-byte key and the room that key names', () => {
		const { room, key } = newInvite();
		expect(parseInvite(`https://x.test/p/${room}`)).toBeUndefined();
		expect(parseInvite(`https://x.test/p/${room}#${key.slice(1)}`)).toBeUndefined();
		expect(parseInvite(`https://x.test/p/short#${key}`)).toBeUndefined();
		expect(parseInvite(`https://x.test/p/${newInvite().room}#${key}`)).toBeUndefined();
		expect(parseInvite(`https://x.test/review/${room}#${key}`)).toBeUndefined();
		expect(parseInvite('not a link')).toBeUndefined();
	});

	it('points the relay socket at the same host, and carries the token as a subprotocol', () => {
		expect(relayUrl('https://caissa.example.com/p/x', 'abcdefgh')).toBe(
			'wss://caissa.example.com/relay/abcdefgh'
		);
		expect(relayUrl('http://localhost:5173', 'abcdefgh')).toBe(
			'ws://localhost:5173/relay/abcdefgh'
		);
		expect(relayProtocols('tok')).toEqual(['caissa.v1', 't.tok']);
	});

	it('derives the token from the key, and the room from the token', () => {
		const invite = newInvite();
		const token = relayToken(invite.key);
		expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
		expect(relayToken(invite.key)).toBe(token);
		expect(relayToken(newInvite().key)).not.toBe(token);
		expect(invite.room).toBe(roomOf(token));
		expect(invite.room).toBe(toBase64Url(sha256(utf8.encode(token)).slice(0, 16)));
	});
});

describe('cipher', () => {
	it('opens what the other side sealed, in both directions', async () => {
		const { host, guest } = await pair();
		expect(text(await guest.open(await host.seal(utf8.encode('e2e4'))))).toBe('e2e4');
		expect(text(await host.open(await guest.seal(utf8.encode('e7e5'))))).toBe('e7e5');
	});

	it('hides the plaintext and never repeats a ciphertext', async () => {
		const { host } = await pair();
		const a = await host.seal(utf8.encode('same move'));
		const b = await host.seal(utf8.encode('same move'));
		expect(toHex(a)).not.toContain(toHex(utf8.encode('same move')));
		expect(toHex(a)).not.toBe(toHex(b));
	});

	it('refuses a frame sealed in its own direction', async () => {
		const { host } = await pair();
		const other = await pair();
		expect(await host.open(await host.seal(utf8.encode('x')))).toBeUndefined();
		expect(await other.guest.open(await host.seal(utf8.encode('x')))).toBeUndefined();
	});

	it('refuses a frame with any byte changed', async () => {
		const { host, guest } = await pair();
		const frame = await host.seal(utf8.encode('resign'));
		for (const index of [0, 1, 20, 24, 25, frame.length - 1]) {
			const tampered = frame.slice();
			tampered[index]! ^= 1;
			expect(await guest.open(tampered)).toBeUndefined();
		}
		expect(await guest.open(frame.slice(0, 30))).toBeUndefined();
		expect(text(await guest.open(frame))).toBe('resign');
	});

	it('refuses a replayed frame but takes frames out of order', async () => {
		const { host, guest } = await pair();
		const frames = await Promise.all(['a', 'b', 'c'].map((m) => host.seal(utf8.encode(m))));
		expect(text(await guest.open(frames[2]!))).toBe('c');
		expect(text(await guest.open(frames[0]!))).toBe('a');
		expect(await guest.open(frames[0]!)).toBeUndefined();
		expect(await guest.open(frames[2]!)).toBeUndefined();
		const twice = await Promise.all([guest.open(frames[1]!), guest.open(frames[1]!)]);
		expect(twice.filter((x) => x !== undefined)).toHaveLength(1);
	});

	it('refuses a frame that fell out of the replay window', async () => {
		const { host, guest } = await pair();
		const old = await host.seal(utf8.encode('old'));
		let last: Uint8Array = old;
		for (let i = 0; i < REPLAY_WINDOW; i++) last = await host.seal(utf8.encode('x'));
		expect(await guest.open(last)).toBeDefined();
		expect(await guest.open(old)).toBeUndefined();
	});

	it('keeps accepting a peer that restarted with a new epoch', async () => {
		const invite = newInvite();
		const guest = await createCipher({ invite, role: 'guest' });
		const before = await createCipher({ invite, role: 'host' });
		const after = await createCipher({ invite, role: 'host' });
		const first = await before.seal(utf8.encode('before'));
		expect(text(await guest.open(first))).toBe('before');
		// The restarted host counts from 1 again, under a key of its own.
		expect(text(await guest.open(await after.seal(utf8.encode('after'))))).toBe('after');
		expect(await guest.open(first)).toBeUndefined();
	});

	it('refuses a frame sealed with another key or for another room', async () => {
		const invite = newInvite();
		const host = await createCipher({ invite, role: 'host' });
		const otherKey = await createCipher({
			invite: { ...invite, key: newInvite().key },
			role: 'guest'
		});
		const otherRoom = await createCipher({
			invite: { ...invite, room: 'another-room' },
			role: 'guest'
		});
		const frame = await host.seal(utf8.encode('x'));
		expect(await otherKey.open(frame)).toBeUndefined();
		expect(await otherRoom.open(frame)).toBeUndefined();
	});
});
