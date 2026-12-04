import { createHmac, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncClient, type Fetch } from './client.ts';
import { FakeServer } from './fake-server.ts';
import { deriveKeys, newSyncKey } from './keys.ts';
import { addPasskey, signInWithPasskey, unwrap, wrap, type Credentials } from './passkey.ts';

const ORIGIN = 'https://caissa.test';
const SALT = new Uint8Array(
	await crypto.subtle.digest('SHA-256', new TextEncoder().encode('caissa sync passkey'))
);

/** Each ceremony the authenticator ran, with the options it was given. */
type Seen = CredentialCreationOptions | CredentialRequestOptions;

const buffer = (bytes: Uint8Array) => new Uint8Array(bytes).buffer;

/** Client data for a ceremony, which names the challenge it answers. */
const clientData = (type: string, challenge: BufferSource) =>
	buffer(
		new TextEncoder().encode(
			JSON.stringify({
				type,
				challenge: Buffer.from(challenge as Uint8Array).toString('base64url'),
				origin: ORIGIN
			})
		)
	);

/**
 * A password manager that syncs its passkeys between the player's devices. Each passkey's `prf`
 * is HMAC-SHA-256 of the salt under a secret of its own; `prf: false` makes the manager run
 * without it, as Bitwarden on iPhone does, and `announcesPrf: false` leaves it unsaid when a
 * passkey is made, though assertions still run it. An assertion carries the user handle the
 * passkey was made with, unless `userHandle: false`.
 */
function passwordManager(
	options: { prf?: boolean; announcesPrf?: boolean; userHandle?: boolean } = {}
) {
	const secrets = new Map<string, Buffer>();
	const users = new Map<string, ArrayBuffer>();
	const seen: Seen[] = [];
	let picked: string | undefined;
	let prf = options.prf !== false;

	const credential = (
		id: string,
		results: Record<string, unknown>,
		response: Record<string, ArrayBuffer | null>
	) =>
		({
			id,
			rawId: buffer(Buffer.from(id, 'base64url')),
			type: 'public-key',
			response,
			getClientExtensionResults: () => ({ prf: results })
		}) as unknown as PublicKeyCredential;

	const credentials: Credentials = {
		async create(request) {
			seen.push(request!);
			const id = randomBytes(16).toString('base64url');
			secrets.set(id, randomBytes(32));
			users.set(id, buffer(request!.publicKey!.user.id as Uint8Array));
			picked = id;
			return credential(id, options.announcesPrf === false ? {} : { enabled: prf }, {
				clientDataJSON: clientData('webauthn.create', request!.publicKey!.challenge),
				attestationObject: buffer(randomBytes(64))
			});
		},
		async get(request) {
			seen.push(request!);
			const allowed = request?.publicKey?.allowCredentials?.map((c) =>
				Buffer.from(c.id as ArrayBuffer).toString('base64url')
			);
			const id = allowed?.length ? allowed[0]! : picked!;
			const response = {
				clientDataJSON: clientData('webauthn.get', request!.publicKey!.challenge),
				authenticatorData: buffer(randomBytes(37)),
				signature: buffer(randomBytes(64)),
				userHandle: options.userHandle === false ? null : users.get(id)!
			};
			const first = request?.publicKey?.extensions?.prf?.eval?.first as Uint8Array | undefined;
			if (!prf || !first) return credential(id, {}, response);
			const output = createHmac('sha256', secrets.get(id)!).update(first).digest();
			return credential(id, { results: { first: buffer(output) } }, response);
		}
	};
	return {
		credentials,
		seen,
		/** Turns `prf` on, as an update to the password manager might. */
		gainPrf: () => (prf = true),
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

/** The player's answer to whether the server may keep the key, and how often they were asked. */
function player(agrees: boolean) {
	const asked = { times: 0 };
	const consent = async () => {
		asked.times++;
		return agrees;
	};
	return { consent, asked };
}

/** The credentials the browser told the password manager to drop. */
function forgotten(): string[] {
	const ids: string[] = [];
	vi.stubGlobal('PublicKeyCredential', {
		signalUnknownCredential: async ({ credentialId }: { credentialId: string }) =>
			void ids.push(credentialId)
	});
	vi.stubGlobal('location', { hostname: 'caissa.test' });
	return ids;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

/** Adds a passkey of `manager` to a new account, with the player answering `agrees`. */
async function added(
	server: FakeServer,
	manager: ReturnType<typeof passwordManager>,
	agrees = true
) {
	const { key, id, client } = await account(server);
	const { consent, asked } = player(agrees);
	const result = await addPasskey({
		credentials: manager.credentials,
		client,
		key,
		account: id,
		consent
	});
	return { key, client, result, asked };
}

const signIn = (server: FakeServer, manager: ReturnType<typeof passwordManager>) =>
	signInWithPasskey({ credentials: manager.credentials, client: stranger(server) });

/**
 * A server that keeps no wrapped key for any passkey and answers every assertion with `key`,
 * as one that wants a new device to sync into an account of its choosing would.
 */
function handingOut(server: FakeServer, key: string) {
	return syncClient({
		origin: ORIGIN,
		fetch: async (input, init) => {
			const { pathname } = new URL(input instanceof Request ? input.url : input);
			if (pathname === '/sync/v1/passkeys/assertions') return Response.json({ key });
			if (/^\/sync\/v1\/passkeys\/[^/]+$/.test(pathname) && (init?.method ?? 'GET') === 'GET')
				return Response.json({ error: 'not_found' }, { status: 404 });
			return server.fetch(input, init);
		}
	});
}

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

describe('a passkey with prf', () => {
	it('carries the sync key end to end, and never asks to let the server keep it', async () => {
		const server = new FakeServer();
		const manager = passwordManager();
		const { key, client, result, asked } = await added(server, manager);

		expect(result).toBe('added');
		expect(await signIn(server, manager)).toEqual({ kind: 'key', key });
		expect(asked.times).toBe(0);
		expect((await client.passkeys()).map((p) => p.held)).toEqual([false]);
	});

	it('is discoverable, and signing in lets the player pick any passkey with the fixed salt', async () => {
		const server = new FakeServer();
		const manager = passwordManager();
		await added(server, manager);
		await signIn(server, manager);

		const [create, check, signedIn] = manager.seen as [
			CredentialCreationOptions,
			CredentialRequestOptions,
			CredentialRequestOptions
		];
		expect(create.publicKey?.authenticatorSelection?.residentKey).toBe('required');
		expect(create.publicKey?.extensions?.prf).toEqual({});
		expect(check.publicKey?.extensions?.prf?.eval?.first).toEqual(SALT);
		expect(signedIn.publicKey?.allowCredentials).toBeUndefined();
		expect(signedIn.publicKey?.extensions?.prf?.eval?.first).toEqual(SALT);
	});

	it('carries the sync key end to end when the password manager leaves prf unsaid as the passkey is made', async () => {
		const server = new FakeServer();
		const manager = passwordManager({ announcesPrf: false });
		const { key, client, result, asked } = await added(server, manager);

		expect(result).toBe('added');
		expect(asked.times).toBe(0);
		expect((await client.passkeys()).map((p) => p.held)).toEqual([false]);
		expect(await signIn(server, manager)).toEqual({ kind: 'key', key });
	});

	it('works end to end on a server that keeps no keys for passkeys', async () => {
		const server = new FakeServer({ holdsPasskeys: false });
		const manager = passwordManager();
		const { key, result } = await added(server, manager);

		expect(result).toBe('added');
		expect(await signIn(server, manager)).toEqual({ kind: 'key', key });
	});

	it('finds no key for a passkey the server keeps nothing for', async () => {
		const server = new FakeServer();
		const manager = passwordManager();
		const { client } = await added(server, manager);
		await client.deleteAccount();

		expect(await signIn(server, manager)).toEqual({ kind: 'unknown' });
	});

	it('comes to nothing when the player dismisses the prompt, and drops the passkey', async () => {
		const server = new FakeServer();
		const manager = passwordManager();
		const dropped = forgotten();
		manager.cancel();

		expect((await added(server, manager)).result).toBe('cancelled');
		expect(dropped).toHaveLength(1);
		expect(await signIn(server, manager)).toEqual({ kind: 'cancelled' });
	});
});

describe('a sync key the server hands out for a passkey', () => {
	it("is refused when it is not the key of the passkey's own account", async () => {
		for (const prf of [true, false]) {
			const server = new FakeServer();
			const manager = passwordManager({ prf });
			await added(server, manager);
			const client = handingOut(server, newSyncKey());

			expect(await signInWithPasskey({ credentials: manager.credentials, client })).toEqual({
				kind: 'unknown'
			});
		}
	});

	it("is taken when it is the passkey's own account's key", async () => {
		const server = new FakeServer();
		const manager = passwordManager({ prf: false });
		const { key } = await added(server, manager);
		const client = handingOut(server, key);

		expect(await signInWithPasskey({ credentials: manager.credentials, client })).toEqual({
			kind: 'key',
			key
		});
	});

	it('is refused when the password manager gives no user handle to check it against', async () => {
		for (const prf of [true, false]) {
			const server = new FakeServer();
			const manager = passwordManager({ prf, userHandle: false });
			await added(server, manager);

			expect(await signIn(server, manager)).toEqual({ kind: 'unknown' });
		}
	});
});

/** A server with every passkey challenge taken, which answers each request for one with 429. */
function outOfChallenges(server: FakeServer): Fetch {
	return async (input, init) => {
		const { pathname } = new URL(input instanceof Request ? input.url : input);
		if (/^\/sync\/v1\/passkeys\/(registrations|sign-ins)$/.test(pathname))
			return Response.json({ error: 'too_many_requests' }, { status: 429 });
		return server.fetch(input, init);
	};
}

describe('a server out of passkey challenges', () => {
	it('keeps no end-to-end passkey from being added or signing in', async () => {
		const server = new FakeServer();
		const fetch = outOfChallenges(server);
		const manager = passwordManager();
		const key = newSyncKey();
		const keys = await deriveKeys(key);
		const client = syncClient({ origin: ORIGIN, credentials: keys, fetch });
		await client.createAccount();
		const { consent } = player(true);

		expect(
			await addPasskey({ credentials: manager.credentials, client, key, account: keys.id, consent })
		).toBe('added');
		const signedIn = signInWithPasskey({
			credentials: manager.credentials,
			client: syncClient({ origin: ORIGIN, fetch })
		});
		expect(await signedIn).toEqual({ kind: 'key', key });
	});

	it('says so for a passkey without prf, and drops the new one', async () => {
		const server = new FakeServer();
		const fetch = outOfChallenges(server);
		const manager = passwordManager({ prf: false });
		const dropped = forgotten();
		const key = newSyncKey();
		const keys = await deriveKeys(key);
		const client = syncClient({ origin: ORIGIN, credentials: keys, fetch });
		await client.createAccount();
		const { consent, asked } = player(true);

		await expect(
			addPasskey({ credentials: manager.credentials, client, key, account: keys.id, consent })
		).rejects.toMatchObject({ code: 'too_many_requests' });
		expect(asked.times).toBe(0);
		expect(dropped).toHaveLength(1);
		await expect(
			signInWithPasskey({
				credentials: manager.credentials,
				client: syncClient({ origin: ORIGIN, fetch })
			})
		).rejects.toMatchObject({ code: 'too_many_requests' });
	});
});

describe('a passkey without prf', () => {
	it('lets the server keep the sync key once the player agrees, and gets it back from there', async () => {
		const server = new FakeServer();
		const manager = passwordManager({ prf: false });
		const { key, client, result, asked } = await added(server, manager);

		expect(result).toBe('held');
		expect(asked.times).toBe(1);
		expect(await signIn(server, manager)).toEqual({ kind: 'key', key });
		const [listed] = await client.passkeys();
		expect(listed!.held).toBe(true);
		// Nothing is wrapped for a device to unwrap.
		expect(await stranger(server).getPasskey(listed!.hash)).toBeUndefined();
	});

	it("answers the server's challenges, which the fake server checks the client data against", async () => {
		const server = new FakeServer();
		const manager = passwordManager({ prf: false });
		const { key } = await added(server, manager);

		// A ceremony with a challenge of the client's own would come to nothing here.
		expect(await signIn(server, manager)).toEqual({ kind: 'key', key });
		const [create, check, signedIn] = manager.seen as [
			CredentialCreationOptions,
			CredentialRequestOptions,
			CredentialRequestOptions
		];
		expect(create.publicKey?.extensions?.prf).toEqual({});
		expect(check.publicKey?.extensions?.prf?.eval?.first).toEqual(SALT);
		expect(signedIn.publicKey?.allowCredentials).toBeUndefined();
		expect(signedIn.publicKey?.extensions?.prf?.eval?.first).toEqual(SALT);
	});

	it('still signs in from the server once the password manager gains prf', async () => {
		const server = new FakeServer();
		const manager = passwordManager({ prf: false });
		const { key } = await added(server, manager);
		manager.gainPrf();

		expect(await signIn(server, manager)).toEqual({ kind: 'key', key });
	});

	it('stores nothing and drops the passkey when the player declines', async () => {
		const server = new FakeServer();
		const manager = passwordManager({ prf: false });
		const dropped = forgotten();
		const { client, result } = await added(server, manager, false);

		expect(result).toBe('declined');
		expect(await client.passkeys()).toEqual([]);
		expect(dropped).toHaveLength(1);
		expect(await signIn(server, manager)).toEqual({ kind: 'unknown' });
	});

	it('is unsupported, without asking, on a server that keeps no keys for passkeys', async () => {
		const server = new FakeServer({ holdsPasskeys: false });
		const manager = passwordManager({ prf: false });
		const dropped = forgotten();
		const { result, asked } = await added(server, manager);

		expect(result).toBe('unsupported');
		expect(asked.times).toBe(0);
		expect(dropped).toHaveLength(1);
	});

	it('signs in to nothing once deleted, or once its account is', async () => {
		const server = new FakeServer();
		const manager = passwordManager({ prf: false });
		const { client } = await added(server, manager);
		const [listed] = await client.passkeys();
		await client.deletePasskey(listed!.hash);
		expect(await signIn(server, manager)).toEqual({ kind: 'unknown' });

		const other = await added(server, manager);
		await other.client.deleteAccount();
		expect(await signIn(server, manager)).toEqual({ kind: 'unknown' });
	});
});
