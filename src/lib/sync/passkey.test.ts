import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { syncClient } from './client.ts';
import { FakeServer } from './fake-server.ts';
import { deriveKeys, newSyncKey } from './keys.ts';
import { addPasskey, signInWithPasskey, unwrap, wrap, type Credentials } from './passkey.ts';

const ORIGIN = 'https://caissa.test';
const SALT = new Uint8Array(
	await crypto.subtle.digest('SHA-256', new TextEncoder().encode('caissa sync passkey'))
);

/** Each ceremony the authenticator ran, with the options it was given. */
type Seen = CredentialCreationOptions | CredentialRequestOptions;

/**
 * A password manager that syncs its passkeys between the player's devices. Each passkey's `prf`
 * is HMAC-SHA-256 of the salt under a secret of its own; `prf: false` makes one without it.
 */
function passwordManager(options: { prf?: boolean } = {}) {
	const passkeys = new Map<string, Buffer>();
	const seen: Seen[] = [];
	let picked: string | undefined;

	const credential = (id: string, prf: Record<string, unknown>) =>
		({
			id,
			rawId: new Uint8Array(Buffer.from(id, 'base64url')).buffer,
			getClientExtensionResults: () => ({ prf })
		}) as unknown as PublicKeyCredential;

	const credentials: Credentials = {
		async create(request) {
			seen.push(request!);
			const id = randomBytes(16).toString('base64url');
			if (options.prf !== false) passkeys.set(id, randomBytes(32));
			picked = id;
			return credential(id, { enabled: options.prf !== false });
		},
		async get(request) {
			seen.push(request!);
			const allowed = request?.publicKey?.allowCredentials?.map((c) =>
				Buffer.from(c.id as ArrayBuffer).toString('base64url')
			);
			const id = allowed?.length ? allowed[0]! : picked!;
			const secret = passkeys.get(id);
			const first = request?.publicKey?.extensions?.prf?.eval?.first as Uint8Array | undefined;
			if (!secret || !first) return credential(id, {});
			const output = createHmac('sha256', secret).update(first).digest();
			return credential(id, { results: { first: new Uint8Array(output).buffer } });
		}
	};
	return {
		credentials,
		seen,
		/** Has the player pick this passkey at the next sign-in. */
		pick: (id: string) => (picked = id),
		cancel() {
			credentials.get = async () => {
				throw new DOMException('The operation was dismissed.', 'NotAllowedError');
			};
		}
	};
}

/** An account on the server, and a client that holds its credentials. */
async function account(server: FakeServer) {
	const key = newSyncKey();
	const keys = await deriveKeys(key);
	const client = syncClient({ origin: ORIGIN, credentials: keys, fetch: server.fetch });
	await client.createAccount();
	return { key, id: keys.id, client };
}

const stranger = (server: FakeServer) => syncClient({ origin: ORIGIN, fetch: server.fetch });

describe('a wrapped sync key', () => {
	const prf = new Uint8Array(32).fill(7);

	it('unwraps with the PRF output that wrapped it', async () => {
		const key = newSyncKey();
		const wrapped = await wrap(prf, key);
		expect(wrapped).toHaveLength(12 + 32 + 16);
		expect(await unwrap(prf, wrapped)).toBe(key);
	});

	it('does not unwrap with another output, nor once altered', async () => {
		const wrapped = await wrap(prf, newSyncKey());
		expect(await unwrap(new Uint8Array(32).fill(8), wrapped)).toBeUndefined();
		wrapped[20]! ^= 1;
		expect(await unwrap(prf, wrapped)).toBeUndefined();
	});
});

describe('a passkey', () => {
	it('carries the sync key to a device that signs in with it', async () => {
		const server = new FakeServer();
		const { key, id, client } = await account(server);
		const manager = passwordManager();

		expect(await addPasskey({ credentials: manager.credentials, client, key, account: id })).toBe(
			'added'
		);
		expect(
			await signInWithPasskey({ credentials: manager.credentials, client: stranger(server) })
		).toEqual({ kind: 'key', key });
	});

	it('is discoverable, and signing in lets the player pick any passkey with the fixed salt', async () => {
		const server = new FakeServer();
		const { key, id, client } = await account(server);
		const manager = passwordManager();
		await addPasskey({ credentials: manager.credentials, client, key, account: id });
		await signInWithPasskey({ credentials: manager.credentials, client: stranger(server) });

		const [create, check, signIn] = manager.seen as [
			CredentialCreationOptions,
			CredentialRequestOptions,
			CredentialRequestOptions
		];
		expect(create.publicKey?.authenticatorSelection?.residentKey).toBe('required');
		expect(create.publicKey?.extensions?.prf).toEqual({});
		expect(check.publicKey?.extensions?.prf?.eval?.first).toEqual(SALT);
		expect(signIn.publicKey?.allowCredentials).toBeUndefined();
		expect(signIn.publicKey?.extensions?.prf?.eval?.first).toEqual(SALT);
	});

	it('stores nothing when the password manager has no PRF', async () => {
		const server = new FakeServer();
		const { key, id, client } = await account(server);
		const manager = passwordManager({ prf: false });

		expect(await addPasskey({ credentials: manager.credentials, client, key, account: id })).toBe(
			'unsupported'
		);
		expect(
			await signInWithPasskey({ credentials: manager.credentials, client: stranger(server) })
		).toEqual({ kind: 'unsupported' });
	});

	it('finds no key for a passkey the server keeps nothing for', async () => {
		const server = new FakeServer();
		const { key, id, client } = await account(server);
		const manager = passwordManager();
		await addPasskey({ credentials: manager.credentials, client, key, account: id });
		await client.deleteAccount();

		expect(
			await signInWithPasskey({ credentials: manager.credentials, client: stranger(server) })
		).toEqual({ kind: 'unknown' });
	});

	it('comes to nothing when the player dismisses the prompt', async () => {
		const server = new FakeServer();
		const { key, id, client } = await account(server);
		const manager = passwordManager();
		manager.cancel();

		expect(await addPasskey({ credentials: manager.credentials, client, key, account: id })).toBe(
			'cancelled'
		);
		expect(
			await signInWithPasskey({ credentials: manager.credentials, client: stranger(server) })
		).toEqual({ kind: 'cancelled' });
	});
});
