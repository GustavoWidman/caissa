/**
 * Passkeys that carry the sync key to a new device, as docs/sync.md lays out under "Passkeys".
 *
 * An end-to-end passkey uses the `prf` extension, which makes the authenticator compute 32
 * bytes from a salt and a secret of the credential's own. A key derived from them wraps the sync
 * key, and the server keeps the wrapped key under the hash of the credential's id. The server
 * never sees the 32 bytes, so it cannot unwrap what it keeps.
 *
 * A password manager without `prf` can still carry the key, server-held: once the player agrees,
 * the server verifies the passkey and keeps the sync key itself, and hands it back for a verified
 * assertion. The server can then read the account.
 */
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from '#lib/online/bytes.ts';
import type { CredentialJSON, SyncClient } from './client.ts';
import { deriveKeys } from './keys.ts';

/** `navigator.credentials`, or a stand-in for it in tests. */
export type Credentials = Pick<CredentialsContainer, 'create' | 'get'>;

/** What adding a passkey came to. */
export type Added =
	/** End to end: only the passkey unwraps the sync key. */
	| 'added'
	/** Server-held: the server keeps the sync key for the passkey. */
	| 'held'
	/** The password manager has no `prf`, and the player kept the key off the server. */
	| 'declined'
	/** The password manager has no `prf`, and this server keeps no keys for passkeys. */
	| 'unsupported'
	| 'cancelled';

/** What signing in with a passkey came to: the sync key, or why there is none. */
export type SignedIn =
	| { readonly kind: 'key'; readonly key: string }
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

/**
 * The server's challenge for a server-held passkey's ceremony, or what kept it from giving one.
 * An end-to-end passkey needs no challenge of the server's, so a server that has none to give,
 * such as one with every challenge taken, keeps no end-to-end passkey from working.
 */
async function serverChallenge(
	start: () => Promise<Uint8Array<ArrayBuffer> | undefined>
): Promise<{ readonly challenge?: Uint8Array<ArrayBuffer>; readonly failure?: unknown }> {
	try {
		return { challenge: await start() };
	} catch (failure) {
		return { failure };
	}
}

const prfOf = (credential: PublicKeyCredential) =>
	credential.getClientExtensionResults().prf?.results?.first;

const encoded = (bytes: ArrayBuffer | null) => (bytes ? toBase64Url(new Uint8Array(bytes)) : null);

/** A new credential as the server verifies it. */
function attestation(credential: PublicKeyCredential): CredentialJSON {
	const response = credential.response as AuthenticatorAttestationResponse;
	return {
		id: credential.id,
		rawId: encoded(credential.rawId)!,
		type: credential.type,
		response: {
			clientDataJSON: encoded(response.clientDataJSON),
			attestationObject: encoded(response.attestationObject)
		}
	};
}

/** An assertion as the server verifies it. */
function assertion(credential: PublicKeyCredential): CredentialJSON {
	const response = credential.response as AuthenticatorAssertionResponse;
	return {
		id: credential.id,
		rawId: encoded(credential.rawId)!,
		type: credential.type,
		response: {
			clientDataJSON: encoded(response.clientDataJSON),
			authenticatorData: encoded(response.authenticatorData),
			signature: encoded(response.signature),
			userHandle: encoded(response.userHandle)
		}
	};
}

/**
 * Creates a discoverable passkey for the account and keeps the sync key with it: end to end when
 * the password manager runs `prf`, and otherwise on the server, once `consent` says the player
 * agrees. A passkey that ends up keeping nothing is dropped from the password manager, where the
 * browser can say so.
 */
export async function addPasskey(options: {
	readonly credentials: Credentials;
	/** A client with the account's credentials. */
	readonly client: SyncClient;
	readonly key: string;
	/** The account id, as the passkey's user, so a second passkey replaces the first. */
	readonly account: string;
	/** Asks the player whether the server may keep the sync key for this passkey. */
	readonly consent: () => Promise<boolean>;
}): Promise<Added> {
	const { challenge, failure } = await serverChallenge(options.client.startRegistration);
	const created = await ceremony(() =>
		options.credentials.create({
			publicKey: {
				rp: { name: 'caissa' },
				user: { id: fromBase64Url(options.account)!, name: 'caissa', displayName: 'caissa' },
				challenge: challenge ?? randomBytes(32),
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
	// Some password managers leave `prf` out of a new passkey's results yet run it on an
	// assertion, so only an assertion tells.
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
	if (asserted === 'cancelled') {
		forget(created);
		return asserted;
	}
	const prf = prfOf(asserted);
	if (prf) {
		await options.client.putPasskey(await hashOf(created), await wrap(prf, options.key));
		return 'added';
	}
	if (!challenge) {
		forget(created);
		if (failure) throw failure;
		return 'unsupported';
	}
	if (!(await options.consent())) {
		forget(created);
		return 'declined';
	}
	try {
		await options.client.addHeldPasskey(challenge, options.key, attestation(created));
	} catch (error) {
		forget(created);
		throw error;
	}
	return 'held';
}

/**
 * Lets the player pick any of their passkeys for this site, and gets the sync key it carries:
 * unwrapped with its `prf` output when the server keeps a wrapped key for it, or else from the
 * server, which verifies the assertion. Either way, the key counts only when it derives the
 * account the passkey was made for, which the authenticator gives as the user handle: a server
 * cannot hand a device the key of an account of its own choosing.
 */
export async function signInWithPasskey(options: {
	readonly credentials: Credentials;
	/** A client with no account: signing in needs none. */
	readonly client: SyncClient;
}): Promise<SignedIn> {
	const { challenge, failure } = await serverChallenge(options.client.startSignIn);
	const asserted = await ceremony(async () =>
		options.credentials.get({
			publicKey: {
				challenge: challenge ?? randomBytes(32),
				userVerification: 'required',
				extensions: { prf: { eval: { first: await salt() } } }
			}
		})
	);
	if (asserted === 'cancelled') return { kind: 'cancelled' };
	const account = encoded((asserted.response as AuthenticatorAssertionResponse).userHandle);
	if (!account) return { kind: 'unknown' };
	const owns = async (key: string) => (await deriveKeys(key)).id === account;
	const prf = prfOf(asserted);
	if (prf) {
		const wrapped = await options.client.getPasskey(await hashOf(asserted));
		const key = wrapped && (await unwrap(prf, wrapped));
		if (key && (await owns(key))) return { kind: 'key', key };
	}
	if (failure) throw failure;
	const key =
		challenge && (await options.client.signInWithHeldPasskey(challenge, assertion(asserted)));
	return key && (await owns(key)) ? { kind: 'key', key } : { kind: 'unknown' };
}

type Signal = (credential: { rpId: string; credentialId: string }) => Promise<void>;

/** Tells the password manager the passkey is unknown here, where the browser can. */
function forget(credential: PublicKeyCredential) {
	const api = globalThis.PublicKeyCredential as { signalUnknownCredential?: Signal } | undefined;
	void api
		?.signalUnknownCredential?.({ rpId: location.hostname, credentialId: credential.id })
		.catch(() => undefined);
}
