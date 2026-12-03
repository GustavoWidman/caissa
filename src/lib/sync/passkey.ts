/**
 * Passkeys that carry the sync key to a new device, as docs/sync.md lays out under "Passkeys".
 * The `prf` extension makes the authenticator compute 32 bytes from a salt and a secret of the
 * credential's own. A key derived from them wraps the sync key, and the server keeps the
 * wrapped key under the hash of the credential's id. The server never sees the 32 bytes, so
 * it cannot unwrap what it keeps.
 */
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from '#lib/online/bytes.ts';
import type { SyncClient } from './client.ts';

/** `navigator.credentials`, or a stand-in for it in tests. */
export type Credentials = Pick<CredentialsContainer, 'create' | 'get'>;

/** What adding a passkey came to. */
export type Added = 'added' | 'unsupported' | 'cancelled';

/** What signing in with a passkey came to: the sync key, or why there is none. */
export type SignedIn =
	| { readonly kind: 'key'; readonly key: string }
	/** The browser or the password manager cannot run `prf`. */
	| { readonly kind: 'unsupported' }
	| { readonly kind: 'cancelled' }
	/** The server keeps no sync key for the passkey the player picked. */
	| { readonly kind: 'unknown' };

const LABEL = 'caissa sync passkey';
const NONCE_BYTES = 12;

/** The salt every evaluation of `prf` takes: `SHA-256("caissa sync passkey")`. */
async function salt(): Promise<Uint8Array<ArrayBuffer>> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(LABEL)));
}

async function wrappingKey(prf: BufferSource): Promise<CryptoKey> {
	const base = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey']);
	return crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8.encode(LABEL) },
		base,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
}

/** `nonce ‖ AES-GCM(HKDF(prf), sync key)`. */
export async function wrap(prf: BufferSource, key: string): Promise<Uint8Array<ArrayBuffer>> {
	const nonce = randomBytes(NONCE_BYTES);
	const sealed = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv: nonce },
		await wrappingKey(prf),
		fromBase64Url(key)!
	);
	const wrapped = new Uint8Array(NONCE_BYTES + sealed.byteLength);
	wrapped.set(nonce);
	wrapped.set(new Uint8Array(sealed), NONCE_BYTES);
	return wrapped;
}

/** The sync key, or undefined when `prf` is not the output that wrapped it. */
export async function unwrap(prf: BufferSource, wrapped: Uint8Array): Promise<string | undefined> {
	try {
		const key = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: wrapped.slice(0, NONCE_BYTES) },
			await wrappingKey(prf),
			wrapped.slice(NONCE_BYTES)
		);
		return toBase64Url(new Uint8Array(key));
	} catch {
		return undefined;
	}
}

/** The name the server keeps a wrapped key under: `SHA-256(credential id)`. */
async function hashOf(credential: PublicKeyCredential): Promise<string> {
	return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', credential.rawId)));
}

/** The credential the ceremony gave, or `cancelled` when the player dismissed it. */
async function ceremony(
	run: () => Promise<Credential | null>
): Promise<PublicKeyCredential | 'cancelled'> {
	try {
		const credential = await run();
		if (credential) return credential as PublicKeyCredential;
	} catch (error) {
		if (!(error instanceof DOMException && error.name === 'NotAllowedError')) throw error;
	}
	return 'cancelled';
}

const prfOf = (credential: PublicKeyCredential) =>
	credential.getClientExtensionResults().prf?.results?.first;

/**
 * Creates a discoverable passkey for the account, evaluates `prf` with it once, and stores the
 * sync key wrapped with the output. A passkey created without `prf` is useless here, so the
 * password manager is told to drop it, where the browser can say so.
 */
export async function addPasskey(options: {
	readonly credentials: Credentials;
	/** A client with the account's credentials. */
	readonly client: SyncClient;
	readonly key: string;
	/** The account id, as the passkey's user, so a second passkey replaces the first. */
	readonly account: string;
}): Promise<Added> {
	const created = await ceremony(() =>
		options.credentials.create({
			publicKey: {
				rp: { name: 'caissa' },
				user: { id: fromBase64Url(options.account)!, name: 'caissa', displayName: 'caissa' },
				challenge: randomBytes(32),
				pubKeyCredParams: [
					{ type: 'public-key', alg: -7 },
					{ type: 'public-key', alg: -257 }
				],
				authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
				extensions: { prf: {} }
			}
		})
	);
	if (created === 'cancelled') return created;
	if (!created.getClientExtensionResults().prf?.enabled) {
		forget(created);
		return 'unsupported';
	}
	const asserted = await ceremony(async () =>
		options.credentials.get({
			publicKey: {
				challenge: randomBytes(32),
				allowCredentials: [{ type: 'public-key', id: created.rawId }],
				userVerification: 'required',
				extensions: { prf: { eval: { first: await salt() } } }
			}
		})
	);
	if (asserted === 'cancelled') return asserted;
	const prf = prfOf(asserted);
	if (!prf) return 'unsupported';
	await options.client.putPasskey(await hashOf(created), await wrap(prf, options.key));
	return 'added';
}

/**
 * Lets the player pick any of their passkeys for this site, and unwraps the sync key the
 * server keeps for it.
 */
export async function signInWithPasskey(options: {
	readonly credentials: Credentials;
	/** A client with no account: reading a wrapped key needs none. */
	readonly client: SyncClient;
}): Promise<SignedIn> {
	const asserted = await ceremony(async () =>
		options.credentials.get({
			publicKey: {
				challenge: randomBytes(32),
				userVerification: 'required',
				extensions: { prf: { eval: { first: await salt() } } }
			}
		})
	);
	if (asserted === 'cancelled') return { kind: 'cancelled' };
	const prf = prfOf(asserted);
	if (!prf) return { kind: 'unsupported' };
	const wrapped = await options.client.getPasskey(await hashOf(asserted));
	const key = wrapped && (await unwrap(prf, wrapped));
	return key ? { kind: 'key', key } : { kind: 'unknown' };
}

type Signal = (credential: { rpId: string; credentialId: string }) => Promise<void>;

/** Tells the password manager the passkey is unknown here, where the browser can. */
function forget(credential: PublicKeyCredential) {
	const api = globalThis.PublicKeyCredential as { signalUnknownCredential?: Signal } | undefined;
	void api
		?.signalUnknownCredential?.({ rpId: location.hostname, credentialId: credential.id })
		.catch(() => undefined);
}
