/**
 * The secrets of a sync account. The account is one random 32-byte sync key, and every other
 * secret derives from it with HKDF-SHA-256 under its own info string, so a device that holds
 * the key holds the whole account. See docs/sync.md, "Keys".
 */
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from '#lib/online/bytes.ts';
import type { RecordKey } from '#lib/store/index.ts';

const KEY_BYTES = 32;
const ID_BYTES = 16;
const AUTH_BYTES = 32;
const NAME_BYTES = 16;

/** A record's name on the server: 16 bytes of HMAC, in base64url. */
export type RecordName = string & { readonly __brand: 'RecordName' };

export interface SyncKeys {
	/** Names the account on the server. */
	readonly id: string;
	/** The bearer token for every request. */
	readonly auth: string;
	/** AES-256-GCM, for every record. */
	readonly data: CryptoKey;
	/** HMAC-SHA-256, which turns a record's key into its name. */
	readonly names: CryptoKey;
}

export function newSyncKey(): string {
	return toBase64Url(randomBytes(KEY_BYTES));
}

/** The key's bytes, or undefined when the text is not a sync key. */
function keyBytes(key: string): Uint8Array<ArrayBuffer> | undefined {
	const raw = fromBase64Url(key);
	return raw?.length === KEY_BYTES && toBase64Url(raw) === key ? raw : undefined;
}

/** The link that carries the key to another device: the key rides in the fragment, which no request sends. */
export const syncLink = (origin: string, key: string): string => `${origin}/account/link#${key}`;

/** The sync key in a link or typed on its own, or undefined when the text holds none. */
export function keyIn(text: string): string | undefined {
	const trimmed = text.trim();
	const key = trimmed.slice(trimmed.lastIndexOf('#') + 1);
	return keyBytes(key) ? key : undefined;
}

export async function deriveKeys(key: string): Promise<SyncKeys> {
	const raw = keyBytes(key);
	if (!raw) throw new Error('a sync key is 32 bytes of base64url');
	const master = await crypto.subtle.importKey('raw', raw, 'HKDF', false, [
		'deriveBits',
		'deriveKey'
	]);
	const params = (info: string): HkdfParams => ({
		name: 'HKDF',
		hash: 'SHA-256',
		salt: new Uint8Array(0),
		info: utf8.encode(info)
	});
	const bits = async (info: string, bytes: number) =>
		toBase64Url(new Uint8Array(await crypto.subtle.deriveBits(params(info), master, bytes * 8)));
	const [id, auth, data, names] = await Promise.all([
		bits('caissa sync id', ID_BYTES),
		bits('caissa sync auth', AUTH_BYTES),
		crypto.subtle.deriveKey(
			params('caissa sync data'),
			master,
			{ name: 'AES-GCM', length: 256 },
			false,
			['encrypt', 'decrypt']
		),
		crypto.subtle.deriveKey(
			params('caissa sync name'),
			master,
			{ name: 'HMAC', hash: 'SHA-256', length: 256 },
			false,
			['sign']
		)
	]);
	return { id, auth, data, names };
}

/** The first 16 bytes of `HMAC(name key, "<kind>:<id>")`, so the server sees neither. */
export async function nameOf(keys: SyncKeys, key: RecordKey): Promise<RecordName> {
	const mac = await crypto.subtle.sign('HMAC', keys.names, utf8.encode(key));
	return toBase64Url(new Uint8Array(mac, 0, NAME_BYTES)) as RecordName;
}
