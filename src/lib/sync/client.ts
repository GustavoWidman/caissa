/**
 * A client for the server's `/sync/v1` routes, as docs/sync.md lays them out under "Protocol".
 * Every answer is read into the types below here, and every failure becomes a `SyncError`.
 */
import { fromBase64Url, toBase64Url } from '#lib/online/bytes.ts';
import type { RecordName } from './keys.ts';

export type SignupMode = 'invite' | 'open';

/** `fetch`, or a stand-in for it in tests. */
export type Fetch = (input: URL | RequestInfo, init?: RequestInit) => Promise<Response>;

/** The codes the server answers an error with. */
const SERVER_CODES = [
	'bad_request',
	'unauthorized',
	'invite_required',
	'invite_invalid',
	'not_found',
	'account_exists',
	'passkey_taken',
	'too_many_passkeys',
	'account_full',
	'blob_too_large',
	'request_too_large',
	'too_many_requests',
	'too_many_accounts',
	'internal'
] as const;

export type SyncErrorCode =
	| (typeof SERVER_CODES)[number]
	/** The host runs without sync: every path answers a plain 404. */
	| 'off'
	/** No answer came. */
	| 'network'
	/** An answer this client cannot read. */
	| 'malformed';

export class SyncError extends Error {
	override readonly name = 'SyncError';
	readonly code: SyncErrorCode;
	/** The seconds to wait before asking again, for `too_many_requests`. */
	readonly retryAfter: number | null;

	constructor(code: SyncErrorCode, retryAfter: number | null = null) {
		super(`sync: ${code}`);
		this.code = code;
		this.retryAfter = retryAfter;
	}
}

export interface Credentials {
	readonly id: string;
	readonly auth: string;
}

/** A record as the server holds it. */
export interface Stored {
	readonly name: RecordName;
	readonly rev: number;
	readonly seq: number;
	readonly blob: Uint8Array<ArrayBuffer>;
}

/** What the account's records take on the server, against its cap. */
export interface Usage {
	readonly bytes: number;
	readonly maxBytes: number;
}

export interface ChangesPage extends Usage {
	readonly epoch: string;
	/** The account's latest `seq`. */
	readonly seq: number;
	/** The `seq` to save once this page is applied, and to ask from next. */
	readonly next: number;
	readonly records: readonly Stored[];
}

export interface Write {
	readonly name: RecordName;
	/** The `rev` the write starts from. */
	readonly base: number;
	readonly blob: Uint8Array<ArrayBuffer>;
}

export interface Pushed {
	readonly epoch: string;
	readonly accepted: readonly {
		readonly name: RecordName;
		readonly rev: number;
		readonly seq: number;
	}[];
	/** The server's current version of each record whose `rev` was not the write's base. */
	readonly rejected: readonly (Stored | Absent)[];
}

/** A record the account does not hold. */
export interface Absent {
	readonly name: RecordName;
	readonly rev: 0;
	readonly seq: 0;
	readonly blob: null;
}

export interface SyncClient {
	mode(): Promise<SignupMode | 'off'>;
	/** Creates the account, or finds it already there with the same auth token. */
	createAccount(invite?: string): Promise<{ readonly epoch: string; readonly created: boolean }>;
	changes(since: number): Promise<ChangesPage>;
	/**
	 * The account's epoch, latest `seq` and storage, read from a page of changes past its last
	 * record, so with none in it. Throws `unauthorized` when the key names no account.
	 */
	account(): Promise<Usage & { readonly epoch: string; readonly seq: number }>;
	push(writes: readonly Write[]): Promise<Pushed>;
	deleteAccount(): Promise<void>;
	putPasskey(hash: string, wrapped: Uint8Array): Promise<void>;
	/** The wrapped key under the hash, or undefined when there is none. */
	getPasskey(hash: string): Promise<Uint8Array | undefined>;
	deletePasskey(hash: string): Promise<void>;
}

export function syncClient(options: {
	/** The origin the server answers on, as the page's own. */
	readonly origin: string;
	readonly credentials?: Credentials;
	readonly fetch?: Fetch;
}): SyncClient {
	const send = options.fetch ?? ((input, init) => fetch(input, init));
	const bearer = options.credentials
		? `Bearer ${options.credentials.id}.${options.credentials.auth}`
		: undefined;

	async function call(method: string, path: string, body?: unknown): Promise<Response> {
		const headers: Record<string, string> = {};
		if (bearer) headers.authorization = bearer;
		if (body !== undefined) headers['content-type'] = 'application/json';
		let response: Response;
		try {
			response = await send(new URL(`/sync/v1${path}`, options.origin), {
				method,
				headers,
				body: body === undefined ? undefined : JSON.stringify(body)
			});
		} catch {
			throw new SyncError('network');
		}
		if (!response.ok) throw await failure(response);
		return response;
	}

	const json = async (response: Response): Promise<Fields> => {
		try {
			return object(await response.json());
		} catch (error) {
			throw error instanceof SyncError ? error : new SyncError('malformed');
		}
	};

	async function changes(since: number): Promise<ChangesPage> {
		const body = await json(await call('GET', `/changes?since=${since}`));
		return {
			epoch: epoch(body.epoch),
			seq: count(body.seq),
			next: count(body.next),
			bytes: count(body.bytes),
			maxBytes: count(body.maxBytes),
			records: array(body.records).map((r) => stored(object(r)))
		};
	}

	return {
		async mode() {
			try {
				const body = await json(await call('GET', ''));
				if (body.signup === 'invite' || body.signup === 'open') return body.signup;
				throw new SyncError('malformed');
			} catch (error) {
				if (error instanceof SyncError && error.code === 'off') return 'off';
				throw error;
			}
		},

		async createAccount(invite) {
			const response = await call('POST', '/accounts', {
				id: options.credentials?.id,
				auth: options.credentials?.auth,
				...(invite === undefined ? {} : { invite })
			});
			return { epoch: epoch((await json(response)).epoch), created: response.status === 201 };
		},

		changes,

		async account() {
			const { epoch, seq, bytes, maxBytes } = await changes(Number.MAX_SAFE_INTEGER);
			return { epoch, seq, bytes, maxBytes };
		},

		async push(writes) {
			const body = await json(
				await call('POST', '/push', {
					writes: writes.map((w) => ({ name: w.name, base: w.base, blob: toBase64Url(w.blob) }))
				})
			);
			return {
				epoch: epoch(body.epoch),
				accepted: array(body.accepted).map((a) => {
					const v = object(a);
					return { name: name(v.name), rev: count(v.rev), seq: count(v.seq) };
				}),
				rejected: array(body.rejected).map((r) => {
					const v = object(r);
					return v.blob === null ? { name: name(v.name), rev: 0, seq: 0, blob: null } : stored(v);
				})
			};
		},

		async deleteAccount() {
			await call('DELETE', '/account');
		},

		async putPasskey(hash, wrapped) {
			await call('PUT', `/passkeys/${hash}`, { wrapped: toBase64Url(wrapped) });
		},

		async getPasskey(hash) {
			try {
				return bytes((await json(await call('GET', `/passkeys/${hash}`))).wrapped);
			} catch (error) {
				if (error instanceof SyncError && error.code === 'not_found') return undefined;
				throw error;
			}
		},

		async deletePasskey(hash) {
			await call('DELETE', `/passkeys/${hash}`);
		}
	};
}

async function failure(response: Response): Promise<SyncError> {
	const retry = Number(response.headers.get('retry-after'));
	const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null;
	let code: unknown;
	try {
		code = ((await response.json()) as { error?: unknown }).error;
	} catch {
		code = undefined;
	}
	if (SERVER_CODES.includes(code as (typeof SERVER_CODES)[number]))
		return new SyncError(code as SyncErrorCode, retryAfter);
	if (response.status === 404) return new SyncError('off');
	return new SyncError(response.status >= 500 ? 'internal' : 'malformed', retryAfter);
}

type Fields = Readonly<Record<string, unknown>>;

function object(value: unknown): Fields {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new SyncError('malformed');
	return value as Fields;
}

function array(value: unknown): readonly unknown[] {
	if (!Array.isArray(value)) throw new SyncError('malformed');
	return value;
}

function count(value: unknown): number {
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
		throw new SyncError('malformed');
	return value;
}

function bytes(value: unknown): Uint8Array<ArrayBuffer> {
	const raw = typeof value === 'string' ? fromBase64Url(value) : undefined;
	if (!raw) throw new SyncError('malformed');
	return raw;
}

function sized(value: unknown, length: number): string {
	if (bytes(value).length !== length) throw new SyncError('malformed');
	return value as string;
}

const epoch = (value: unknown): string => sized(value, 16);
const name = (value: unknown): RecordName => sized(value, 16) as RecordName;

function stored(v: Fields): Stored {
	return { name: name(v.name), rev: count(v.rev), seq: count(v.seq), blob: bytes(v.blob) };
}
