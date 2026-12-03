/**
 * The sync loop of docs/sync.md, "A sync". A run goes through steps, and each step reads the
 * state the store holds rather than what an earlier step meant to do, so a run cut short at any
 * point and run again ends where one whole run would:
 *
 * - `reread`: open the records set aside, in case this build reads them.
 * - `pull`: read the account's changes from the saved `seq`, page by page, applying each page
 *   and saving its `seq` in one transaction. A new epoch starts the account over from `seq` 0.
 * - `push`: push every pending record that is not in conflict, in rounds, until none is left
 *   or the rounds run out. A rejected write merges with the account's version and goes again.
 */
import type {
	ConflictSide,
	GameId,
	Incoming,
	Outgoing,
	SetAside,
	Settled,
	Store,
	SyncAccount
} from '#lib/store/index.ts';
import {
	syncClient,
	type Fetch,
	type Stored,
	type SyncClient,
	type Usage,
	type Write
} from './client.ts';
import { deriveKeys, nameOf, type RecordName, type SyncKeys } from './keys.ts';
import { joinHelp } from './merge.ts';
import { reconcile } from './reconcile.ts';
import { SCHEMA, open, seal } from './seal.ts';

export interface EngineOptions {
	readonly store: Store;
	/** The origin the server answers on, as the page's own. */
	readonly origin: string;
	readonly fetch?: Fetch;
	/** The newest record schema this build reads and writes. */
	readonly schema?: number;
}

/** Push rounds in one run, so that records the account keeps refusing wait for the next run. */
const PUSH_ROUNDS = 3;
/** The JSON a push sends at most, under the server's default 1 MiB cap on a request. */
const PUSH_BYTES = 768 * 1024;

type Step =
	| { readonly kind: 'reread' }
	| { readonly kind: 'pull' }
	| { readonly kind: 'push'; readonly round: number }
	| { readonly kind: 'done' };

interface Run {
	readonly store: Store;
	readonly keys: SyncKeys;
	readonly client: SyncClient;
	readonly schema: number;
	/** What the account's records take, as the last page read said; null once a push changed it. */
	usage: Usage | null;
}

/**
 * Turns sync on for this device with the account's key, creating the account when the server
 * lacks it. The first sync then counts as a new epoch, so every record on the device syncs.
 */
export async function link(options: EngineOptions, key: string, invite?: string): Promise<void> {
	const keys = await deriveKeys(key);
	await clientOf(options, keys).createAccount(invite);
	await use(options.store, key);
}

/**
 * Turns sync on for this device with the key of an account the server holds, as another device
 * shows it. Throws `unauthorized` when the server holds no account under the key.
 */
export async function join(options: EngineOptions, key: string): Promise<void> {
	await clientOf(options, await deriveKeys(key)).account();
	await use(options.store, key);
}

async function use(store: Store, key: string) {
	const account = await store.sync.account.get();
	if (account?.key !== key) await store.sync.account.put({ key, epoch: null, seq: 0 });
}

/**
 * Keeps one version of a conflicting game, with the record of help joined from both, for the
 * next sync to push over the account's version. Resolves to false when the game has no conflict.
 */
export function keep(store: Store, id: GameId, side: ConflictSide): Promise<boolean> {
	return store.sync.conflicts.resolve(id, ({ local, remote }) => ({
		...(side === 'local' ? local : remote),
		...joinHelp(local, remote),
		updatedAt: Math.max(local.updatedAt, remote.updatedAt)
	}));
}

/** Runs one sync to its end. Resolves to `off` when sync is not on; throws a `SyncError`. */
export async function sync(options: EngineOptions): Promise<'off' | 'synced'> {
	const account = await options.store.sync.account.get();
	if (!account) return 'off';
	const keys = await deriveKeys(account.key);
	const run: Run = {
		store: options.store,
		keys,
		client: clientOf(options, keys),
		schema: options.schema ?? SCHEMA,
		usage: null
	};
	let step: Step = { kind: 'reread' };
	while (step.kind !== 'done') step = await advance(run, step);
	const { bytes, maxBytes } = run.usage ?? (await run.client.account());
	// Saved only for the account the run synced, should the device have left it meanwhile.
	const current = await options.store.sync.account.get();
	if (current?.key === account.key)
		await options.store.sync.account.put({
			...current,
			synced: { at: Date.now(), bytes, maxBytes }
		});
	return 'synced';
}

const clientOf = (options: EngineOptions, keys: SyncKeys) =>
	syncClient({ origin: options.origin, credentials: keys, fetch: options.fetch });

function advance(run: Run, step: Exclude<Step, { kind: 'done' }>): Promise<Step> {
	switch (step.kind) {
		case 'reread':
			return reread(run);
		case 'pull':
			return pull(run);
		case 'push':
			return push(run, step.round);
	}
}

/** Opens records the server sent, setting aside the ones this build cannot read. */
async function openAll(run: Run, records: readonly Stored[]) {
	const incoming: Incoming[] = [];
	const unreadable: SetAside[] = [];
	const opened = await Promise.all(
		records.map((r) => open(run.keys, r.name, r.rev, r.blob, run.schema))
	);
	records.forEach((r, i) => {
		const one = opened[i]!;
		if (one.kind === 'record')
			incoming.push({ key: one.key, name: r.name, rev: r.rev, record: one.record });
		else unreadable.push({ name: r.name, rev: r.rev, blob: r.blob });
	});
	return { incoming, unreadable };
}

async function reread(run: Run): Promise<Step> {
	const waiting = await run.store.sync.setAside.list();
	const { incoming } = await openAll(
		run,
		waiting.map((r) => ({
			name: r.name as RecordName,
			rev: r.rev,
			seq: 0,
			blob: new Uint8Array(r.blob)
		}))
	);
	if (incoming.length) await run.store.sync.receive({ incoming, unreadable: [] }, reconcile);
	return { kind: 'pull' };
}

async function pull(run: Run): Promise<Step> {
	for (;;) {
		const account = await run.store.sync.account.get();
		if (!account) return { kind: 'done' };
		const page = await run.client.changes(account.seq);
		if (page.epoch !== account.epoch) {
			await run.store.sync.restart(page.epoch);
			// A page read from `seq` 0 is already the new epoch's first.
			if (account.seq !== 0) continue;
		}
		run.usage = { bytes: page.bytes, maxBytes: page.maxBytes };
		const { incoming, unreadable } = await openAll(run, page.records);
		await run.store.sync.receive({ incoming, unreadable, seq: page.next }, reconcile);
		if (page.next >= page.seq) return { kind: 'push', round: 1 };
	}
}

async function push(run: Run, round: number): Promise<Step> {
	const account = await run.store.sync.account.get();
	if (!account) return { kind: 'done' };
	const conflicts = new Set((await run.store.sync.conflicts.list()).map((c) => c.id));
	const outgoing = (await run.store.sync.outgoing()).filter(
		(o) => !(o.record.kind === 'game' && conflicts.has(o.record.value.id))
	);
	// A deletion of a record the account never held has nothing to delete there.
	const local = outgoing.filter(
		(o) => o.record.kind !== 'settings' && o.record.value.deleted && o.state.rev === null
	);
	if (local.length)
		await run.store.sync.settle(
			local.map((o) => ({ key: o.state.key, rev: null, change: o.state.change }))
		);
	const sending = outgoing.filter((o) => !local.includes(o));
	if (!sending.length || round > PUSH_ROUNDS) return { kind: 'done' };

	const sealed = await Promise.all(sending.map((o) => sealOne(run, o)));
	for (const batch of batches(sealed)) {
		const step = await pushBatch(run, account, batch);
		if (step) return step;
	}
	return { kind: 'push', round: round + 1 };
}

interface Sealed {
	readonly outgoing: Outgoing;
	readonly write: Write;
}

async function sealOne(run: Run, outgoing: Outgoing): Promise<Sealed> {
	const name = await nameOf(run.keys, outgoing.state.key);
	const base = outgoing.state.rev ?? 0;
	const blob = await seal(run.keys, name, base + 1, outgoing.record, run.schema);
	return { outgoing, write: { name, base, blob } };
}

/** Groups writes into pushes that each stay under `PUSH_BYTES`. */
function* batches(sealed: readonly Sealed[]): Generator<Sealed[]> {
	let batch: Sealed[] = [];
	let bytes = 0;
	for (const one of sealed) {
		const size = Math.ceil((one.write.blob.length * 4) / 3) + 128;
		if (batch.length && bytes + size > PUSH_BYTES) {
			yield batch;
			batch = [];
			bytes = 0;
		}
		batch.push(one);
		bytes += size;
	}
	if (batch.length) yield batch;
}

/** Pushes one batch and records what the account made of it; a step to go to instead, if any. */
async function pushBatch(
	run: Run,
	account: SyncAccount,
	batch: readonly Sealed[]
): Promise<Step | undefined> {
	const answer = await run.client.push(batch.map((s) => s.write));
	if (answer.accepted.length) run.usage = null;
	// The account started over since the pull; the pull starts this device over too.
	if (answer.epoch !== account.epoch) return { kind: 'pull' };
	const sent = new Map(batch.map((s) => [s.write.name, s.outgoing]));
	const settled: Settled[] = answer.accepted.flatMap((a) => {
		const o = sent.get(a.name);
		return o ? [{ key: o.state.key, rev: a.rev, change: o.state.change, record: o.record }] : [];
	});
	// A record the account does not hold: the next write of it starts from nothing.
	for (const r of answer.rejected) {
		const o = sent.get(r.name);
		if (r.blob === null && o) settled.push({ key: o.state.key, rev: 0, change: o.state.pushed });
	}
	await run.store.sync.settle(settled);
	const current = answer.rejected.filter((r): r is Stored => r.blob !== null);
	if (current.length) await run.store.sync.receive(await openAll(run, current), reconcile);
	return undefined;
}
