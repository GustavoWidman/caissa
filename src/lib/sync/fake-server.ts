/**
 * The server's `/sync/v1` routes in memory, as docs/sync.md lays them out under "Protocol", for
 * tests of the sync engine. It answers through `fetch`, so the engine and its client run as
 * they do against `caissa serve`.
 *
 * Tests can cut a call short (`intercept`), take and restore a backup, lose every account, or
 * serve a record the server should not.
 */
import { fromBase64Url, randomBytes, toBase64Url } from '#lib/online/bytes.ts';
import type { Fetch } from './client.ts';

interface Row {
	readonly rev: number;
	readonly seq: number;
	readonly blob: string;
}

interface Account {
	readonly auth: string;
	epoch: string;
	seq: number;
	readonly records: Map<string, Row>;
}

/** A call as `intercept` sees it, numbered from 1 across the server's life. */
export interface Call {
	readonly n: number;
	readonly method: string;
	readonly path: string;
}

/**
 * What becomes of a call: `drop` fails it before the server sees it, and `lose` lets the
 * server apply it, then fails it as if the answer never came back.
 */
export type Fate = 'drop' | 'lose' | undefined;

export interface Backup {
	readonly accounts: ReadonlyMap<string, Account>;
}

const PAGE_RECORDS = 1000;
const PAGE_BYTES = 1 << 20;

const newEpoch = () => toBase64Url(randomBytes(16));

/** Unpadded base64url of exactly `bytes` bytes, as the server reads binary values. */
function sized(value: unknown, bytes?: number): value is string {
	if (typeof value !== 'string') return false;
	const raw = fromBase64Url(value);
	return (
		raw !== undefined && toBase64Url(raw) === value && (bytes === undefined || raw.length === bytes)
	);
}

const isCount = (value: unknown): value is number =>
	typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function copy(accounts: ReadonlyMap<string, Account>): Map<string, Account> {
	return new Map([...accounts].map(([id, a]) => [id, { ...a, records: new Map(a.records) }]));
}

export class FakeServer {
	#accounts = new Map<string, Account>();
	/** Each wrapped key by its passkey's hash, with the account that stored it. */
	#passkeys = new Map<string, { readonly account: Account; readonly wrapped: string }>();
	#calls = 0;
	readonly #pageRecords: number;
	/** Decides each call's fate before the server sees it. */
	intercept: ((call: Call) => Fate | Promise<Fate>) | undefined;

	constructor(options: { readonly pageRecords?: number } = {}) {
		this.#pageRecords = options.pageRecords ?? PAGE_RECORDS;
	}

	/** How many calls reached `fetch`, cut short or not. */
	get calls(): number {
		return this.#calls;
	}

	readonly fetch: Fetch = async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		const method = init?.method ?? 'GET';
		const call = { n: ++this.#calls, method, path: url.pathname };
		const fate = await this.intercept?.(call);
		if (fate === 'drop') throw new TypeError('the request never arrived');
		const headers = new Headers(init?.headers);
		const body = typeof init?.body === 'string' ? init.body : undefined;
		const response = this.#handle(method, url, headers.get('authorization'), body);
		if (fate === 'lose') throw new TypeError('the answer never came back');
		return response;
	};

	/** The records of the account `id` holds, by name. */
	records(id: string): ReadonlyMap<string, Row> {
		return this.#accounts.get(id)?.records ?? new Map();
	}

	backup(): Backup {
		return { accounts: copy(this.#accounts) };
	}

	/** Puts a backup back, as `caissa restore` does: every account gets a new epoch. */
	restore(backup: Backup) {
		this.#accounts = copy(backup.accounts);
		for (const account of this.#accounts.values()) account.epoch = newEpoch();
	}

	/** Forgets every account, as a server that lost its database. */
	lose() {
		this.#accounts.clear();
		this.#passkeys.clear();
	}

	/** Serves `row`'s `rev` and blob as the record's current version again, under a new `seq`. */
	serve(id: string, name: string, row: Pick<Row, 'rev' | 'blob'>) {
		const account = this.#accounts.get(id)!;
		account.records.set(name, { rev: row.rev, blob: row.blob, seq: ++account.seq });
	}

	#handle(method: string, url: URL, authorization: string | null, body?: string): Response {
		const route = `${method} ${url.pathname}`;
		if (route === 'GET /sync/v1') return json(200, { signup: 'open' });
		if (route === 'POST /sync/v1/accounts') return this.#create(body);
		const passkey = url.pathname.match(/^\/sync\/v1\/passkeys\/([^/]+)$/)?.[1];
		if (passkey && method === 'GET') {
			const stored = this.#passkeys.get(passkey);
			return stored ? json(200, { wrapped: stored.wrapped }) : json(404, { error: 'not_found' });
		}
		const account = this.#authorized(authorization);
		if (!account) return json(401, { error: 'unauthorized' }, { 'www-authenticate': 'Bearer' });
		if (route === 'GET /sync/v1/changes') return this.#changes(account, url.searchParams);
		if (route === 'POST /sync/v1/push') return this.#push(account, body);
		if (route === 'DELETE /sync/v1/account') {
			for (const [id, a] of this.#accounts) if (a === account) this.#accounts.delete(id);
			for (const [hash, p] of this.#passkeys)
				if (p.account === account) this.#passkeys.delete(hash);
			return new Response(null, { status: 204 });
		}
		if (passkey && sized(passkey, 32)) {
			const stored = this.#passkeys.get(passkey);
			if (stored && stored.account !== account) return json(409, { error: 'passkey_taken' });
			if (method === 'PUT') {
				const wrapped = parse(body)?.wrapped;
				if (!sized(wrapped)) return json(400, { error: 'bad_request' });
				this.#passkeys.set(passkey, { account, wrapped });
				return new Response(null, { status: 204 });
			}
			if (method === 'DELETE' && stored) {
				this.#passkeys.delete(passkey);
				return new Response(null, { status: 204 });
			}
		}
		return json(404, { error: 'not_found' });
	}

	#authorized(authorization: string | null): Account | undefined {
		const [id, auth] = authorization?.match(/^Bearer ([^.]+)\.(.+)$/)?.slice(1) ?? [];
		if (!sized(id, 16) || !sized(auth, 32)) return undefined;
		const account = this.#accounts.get(id);
		return account?.auth === auth ? account : undefined;
	}

	#create(body?: string): Response {
		const v = parse(body);
		if (!v || !sized(v.id, 16) || !sized(v.auth, 32)) return json(400, { error: 'bad_request' });
		const known = this.#accounts.get(v.id);
		if (known)
			return known.auth === v.auth
				? json(200, { epoch: known.epoch })
				: json(409, { error: 'account_exists' });
		const account: Account = { auth: v.auth, epoch: newEpoch(), seq: 0, records: new Map() };
		this.#accounts.set(v.id, account);
		return json(201, { epoch: account.epoch });
	}

	#changes(account: Account, query: URLSearchParams): Response {
		const since = Number(query.get('since'));
		if (!/^\d+$/.test(query.get('since') ?? '')) return json(400, { error: 'bad_request' });
		const newer = [...account.records]
			.filter(([, row]) => row.seq > since)
			.sort(([, a], [, b]) => a.seq - b.seq);
		const records = [];
		let bytes = 0;
		for (const [name, row] of newer) {
			if (records.length === this.#pageRecords || bytes > PAGE_BYTES) break;
			records.push({ name, rev: row.rev, seq: row.seq, blob: row.blob });
			bytes += fromBase64Url(row.blob)!.length;
		}
		const more = records.length < newer.length;
		const used = [...account.records.values()].reduce(
			(sum, row) => sum + fromBase64Url(row.blob)!.length,
			0
		);
		return json(200, {
			epoch: account.epoch,
			seq: account.seq,
			next: more ? records.at(-1)!.seq : account.seq,
			bytes: used,
			maxBytes: 64 << 20,
			records
		});
	}

	#push(account: Account, body?: string): Response {
		const writes = parse(body)?.writes;
		if (!Array.isArray(writes)) return json(400, { error: 'bad_request' });
		const valid = writes.every(
			(w: Record<string, unknown>) =>
				typeof w === 'object' && sized(w.name, 16) && isCount(w.base) && sized(w.blob)
		);
		if (!valid) return json(400, { error: 'bad_request' });
		const accepted = [];
		const rejected: string[] = [];
		for (const w of writes as { name: string; base: number; blob: string }[]) {
			const rev = account.records.get(w.name)?.rev ?? 0;
			if (rev !== w.base) {
				rejected.push(w.name);
				continue;
			}
			const row = { rev: rev + 1, seq: ++account.seq, blob: w.blob };
			account.records.set(w.name, row);
			accepted.push({ name: w.name, rev: row.rev, seq: row.seq });
		}
		return json(200, {
			epoch: account.epoch,
			accepted,
			// As the whole push left each record.
			rejected: rejected.map((name) => {
				const row = account.records.get(name);
				return row
					? { name, rev: row.rev, seq: row.seq, blob: row.blob }
					: { name, rev: 0, seq: 0, blob: null };
			})
		});
	}
}

function parse(body?: string): Record<string, unknown> | undefined {
	try {
		const value: unknown = JSON.parse(body ?? '');
		return typeof value === 'object' && value !== null
			? (value as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...headers }
	});
}
