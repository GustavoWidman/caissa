import { fromBase64Url, randomBytes, toBase64Url, utf8 } from './bytes.ts';

/** The player who made the link, and the one who opened it. */
export type Role = 'host' | 'guest';

export const otherRole = (role: Role): Role => (role === 'host' ? 'guest' : 'host');

/**
 * What a link to a game carries: the room the relay pairs the two browsers in, and the key
 * that encrypts everything they say. The key travels in the link's fragment, which a browser
 * never sends to a server.
 */
export interface Invite {
	readonly room: string;
	readonly key: string;
}

const ROOM_BYTES = 12;
const KEY_BYTES = 32;

export function newInvite(): Invite {
	return { room: toBase64Url(randomBytes(ROOM_BYTES)), key: toBase64Url(randomBytes(KEY_BYTES)) };
}

/** `https://<host>/p/<room>#<key>` */
export function inviteUrl(origin: string, { room, key }: Invite): string {
	return `${new URL(origin).origin}/p/${room}#${key}`;
}

const ROOM = /^[A-Za-z0-9_-]{8,64}$/;

/** The invite in a link, or undefined when the link carries none. */
export function parseInvite(link: string | URL): Invite | undefined {
	let url: URL;
	try {
		url = new URL(link);
	} catch {
		return undefined;
	}
	const room = /^\/p\/([^/]+)\/?$/.exec(url.pathname)?.[1];
	const key = url.hash.slice(1);
	if (!room || !ROOM.test(room) || fromBase64Url(key)?.length !== KEY_BYTES) return undefined;
	return { room, key };
}

/**
 * The relay socket for a room, on the same host as the page by default, with the room's
 * admission token.
 */
export function relayUrl(origin: string, room: string, token: string): string {
	const url = new URL(`/relay/${room}`, origin);
	url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
	url.searchParams.set('t', token);
	return url.href;
}

const TOKEN_BYTES = 16;

/**
 * The token that admits a socket to the invite's room on the relay: HKDF-SHA-256 of the link's
 * key with the info "relay". The relay holds a room to the first token it sees, so someone who
 * knows the room but not the key cannot take a place in it. The token reveals nothing of the
 * keys that seal the frames, which come from the same key under other infos.
 */
export async function relayToken(invite: Invite): Promise<string> {
	const raw = fromBase64Url(invite.key);
	if (raw?.length !== KEY_BYTES) throw new Error('the link key must be 32 bytes');
	const master = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
	const bits = await crypto.subtle.deriveBits(
		{
			name: 'HKDF',
			hash: 'SHA-256',
			salt: utf8.encode(`caissa room ${invite.room}`),
			info: utf8.encode('relay')
		},
		master,
		TOKEN_BYTES * 8
	);
	return toBase64Url(new Uint8Array(bits));
}

/**
 * Seals and opens the frames between the two players.
 *
 * Each direction has its own AES-256-GCM key, derived with HKDF-SHA-256 from the link's key,
 * the room and the sender's role. Every run of the app, as when a page reloads, also starts a
 * fresh random 16-byte epoch that goes into the derivation, so a counter never meets the same
 * key twice. A frame is
 *
 *     version (1) | epoch (16) | counter (8, big-endian) | ciphertext and tag
 *
 * with the counter as the GCM nonce and the header as associated data. `open` refuses a frame
 * that fails authentication, comes from the wrong direction, or repeats a counter it has
 * already opened within the epoch's replay window.
 */
export interface Cipher {
	seal(plain: Uint8Array): Promise<Uint8Array<ArrayBuffer>>;
	/** The plaintext, or undefined for a forged, damaged, foreign or replayed frame. */
	open(frame: Uint8Array): Promise<Uint8Array | undefined>;
}

export const FRAME_VERSION = 1;
const EPOCH_BYTES = 16;
const HEADER_BYTES = 1 + EPOCH_BYTES + 8;
/** Counters this far behind the highest one seen are refused outright. */
export const REPLAY_WINDOW = 1024;
/** Peer epochs kept at once; a page reload starts a new one. */
const EPOCHS_KEPT = 32;

interface Inbound {
	readonly key: Promise<CryptoKey>;
	highest: number;
	readonly seen: Set<number>;
}

export async function createCipher(options: {
	readonly invite: Invite;
	readonly role: Role;
	/** Fixed only in tests; random otherwise. */
	readonly epoch?: Uint8Array;
}): Promise<Cipher> {
	const raw = fromBase64Url(options.invite.key);
	if (raw?.length !== KEY_BYTES) throw new Error('the link key must be 32 bytes');
	const master = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
	const salt = utf8.encode(`caissa room ${options.invite.room}`);

	const derive = (sender: Role, epoch: Uint8Array) =>
		crypto.subtle.deriveKey(
			{
				name: 'HKDF',
				hash: 'SHA-256',
				salt,
				info: utf8.encode(`caissa/${FRAME_VERSION} ${sender} ${toBase64Url(epoch)}`)
			},
			master,
			{ name: 'AES-GCM', length: 256 },
			false,
			['encrypt', 'decrypt']
		);

	const epoch = options.epoch ?? randomBytes(EPOCH_BYTES);
	if (epoch.length !== EPOCH_BYTES) throw new Error('an epoch is 16 bytes');
	const sealKey = await derive(options.role, epoch);
	const peer = options.role === 'host' ? 'guest' : 'host';
	const inbound = new Map<string, Inbound>();
	let counter = 0;

	const nonceOf = (header: Uint8Array) => {
		const nonce = new Uint8Array(12);
		nonce.set(header.subarray(1 + EPOCH_BYTES), 4);
		return nonce;
	};

	return {
		async seal(plain) {
			const header = new Uint8Array(HEADER_BYTES);
			header[0] = FRAME_VERSION;
			header.set(epoch, 1);
			new DataView(header.buffer).setBigUint64(1 + EPOCH_BYTES, BigInt(++counter));
			const sealed = await crypto.subtle.encrypt(
				{ name: 'AES-GCM', iv: nonceOf(header), additionalData: header },
				sealKey,
				plain as Uint8Array<ArrayBuffer>
			);
			const frame = new Uint8Array(HEADER_BYTES + sealed.byteLength);
			frame.set(header);
			frame.set(new Uint8Array(sealed), HEADER_BYTES);
			return frame;
		},

		async open(frame) {
			if (frame.length < HEADER_BYTES + 16 || frame[0] !== FRAME_VERSION) return undefined;
			const header = frame.slice(0, HEADER_BYTES);
			const n = Number(new DataView(header.buffer).getBigUint64(1 + EPOCH_BYTES));
			const id = toBase64Url(header.subarray(1, 1 + EPOCH_BYTES));
			let state = inbound.get(id);
			if (!state) {
				state = {
					key: derive(peer, header.subarray(1, 1 + EPOCH_BYTES)),
					highest: 0,
					seen: new Set()
				};
				inbound.set(id, state);
			}
			const fresh = (s: Inbound) => n > s.highest - REPLAY_WINDOW && !s.seen.has(n);
			if (!fresh(state)) return undefined;
			let plain: ArrayBuffer;
			try {
				plain = await crypto.subtle.decrypt(
					{ name: 'AES-GCM', iv: nonceOf(header), additionalData: header },
					await state.key,
					frame.slice(HEADER_BYTES)
				);
			} catch {
				if (state.highest === 0) inbound.delete(id);
				return undefined;
			}
			// Another copy of the frame may have been opened while this one was decrypting.
			if (!fresh(state)) return undefined;
			state.seen.add(n);
			if (n > state.highest) {
				state.highest = n;
				for (const old of state.seen) if (old <= n - REPLAY_WINDOW) state.seen.delete(old);
			}
			// The newest epoch is kept last, so the first one is the stalest.
			inbound.delete(id);
			inbound.set(id, state);
			if (inbound.size > EPOCHS_KEPT) inbound.delete(inbound.keys().next().value!);
			return new Uint8Array(plain);
		}
	};
}
