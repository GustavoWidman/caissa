/**
 * The device's sync account, as the account screens show it and act on it. The root layout
 * starts it with the app's store once the first screen is up; until then, and without a
 * store, it stays `loading` and the screens show no account.
 */
import type { ConflictSide, GameConflict, GameId, LastSync, Store } from '#lib/store/index.ts';
import {
	SyncError,
	syncClient,
	type ListedPasskey,
	type SignupMode,
	type SyncErrorCode
} from './client.ts';
import { join, keep, link } from './engine.ts';
import { deriveKeys, newSyncKey } from './keys.ts';
import { addPasskey, signInWithPasskey, type Added, type SignedIn } from './passkey.ts';
import { startSync, type Scheduler } from './schedule.ts';

export type AccountState =
	| { readonly kind: 'loading' }
	| { readonly kind: 'signed-out' }
	| {
			readonly kind: 'linked';
			readonly key: string;
			readonly synced: LastSync | null;
			/** Records changed on this device since they last reached the account. */
			readonly pending: number;
			/** Records this build cannot read, which wait for an update. */
			readonly setAside: number;
			/** Games that went two ways, each waiting for the player to keep one. */
			readonly conflicts: readonly GameConflict[];
	  };

/** What stopped the last sync: a server's error, or `failed` for anything else. */
export type Problem = SyncErrorCode | 'failed';

class Session {
	/** The server's signup mode, or null until it answers. */
	mode = $state<SignupMode | 'off' | null>(null);
	account = $state.raw<AccountState>({ kind: 'loading' });
	syncing = $state(false);
	problem = $state<Problem | null>(null);

	#store: Store | undefined;
	#scheduler: Scheduler | undefined;
	#origin = '';

	/** Starts syncing the store. Returns the function that stops it. */
	start(store: Store, origin = location.origin): () => void {
		this.#store = store;
		this.#origin = origin;
		const scheduler = startSync(
			store,
			{
				onstart: () => (this.syncing = true),
				onend: (error) => {
					this.syncing = false;
					this.problem = error === null ? null : problemOf(error);
					void this.refresh();
				}
			},
			origin
		);
		this.#scheduler = scheduler;
		void this.refresh();
		return () => scheduler.stop();
	}

	/** Asks the server whether it syncs, once it is reachable. */
	async checkMode(): Promise<void> {
		try {
			this.mode = await syncClient({ origin: this.#origin || location.origin }).mode();
		} catch {
			// Unknown until the server answers.
		}
	}

	/** Reads the account and its counts again. */
	async refresh(): Promise<void> {
		const store = this.#store;
		if (!store) return;
		const account = await store.sync.account.get();
		if (!account) {
			this.account = { kind: 'signed-out' };
			this.problem = null;
			return;
		}
		const [pending, setAside, conflicts] = await Promise.all([
			store.sync.pending(),
			store.sync.setAside.list(),
			store.sync.conflicts.list()
		]);
		this.account = {
			kind: 'linked',
			key: account.key,
			synced: account.synced ?? null,
			pending: pending.length,
			setAside: setAside.length,
			conflicts
		};
	}

	syncNow(): Promise<void> {
		return this.#scheduler?.now() ?? Promise.resolve();
	}

	/** Creates an account for this device. Throws a `SyncError`. */
	turnOn(invite?: string): Promise<void> {
		return this.#change(() => link(this.#options(), newSyncKey(), invite));
	}

	/** Links this device to an account another device shows. Throws a `SyncError`. */
	join(key: string): Promise<void> {
		return this.#change(() => join(this.#options(), key));
	}

	/** Creates the account again from this device, after the server lost it. */
	restore(invite?: string): Promise<void> {
		const key = this.#key();
		return this.#change(() => link(this.#options(), key, invite));
	}

	/** Keeps one version of a conflicting game, and syncs it. */
	keep(id: GameId, side: ConflictSide): Promise<void> {
		return this.#change(async () => void (await keep(this.#store!, id, side)));
	}

	/** Stops syncing; the games, puzzles and settings stay. */
	signOut(): Promise<void> {
		return this.#change(() => this.#store!.sync.signOut());
	}

	/** Deletes the account on the server, then signs out. Throws a `SyncError`. */
	deleteAccount(): Promise<void> {
		const key = this.#key();
		return this.#change(async () => {
			try {
				await syncClient({
					origin: this.#origin,
					credentials: await deriveKeys(key)
				}).deleteAccount();
			} catch (error) {
				// The server holds no such account already.
				if (!(error instanceof SyncError && error.code === 'unauthorized')) throw error;
			}
			await this.#store!.sync.signOut();
		});
	}

	/** Deletes everything on this device and signs it out, with no deletion synced. */
	eraseDevice(): Promise<void> {
		return this.#change(() => this.#store!.clear());
	}

	/** Adds a passkey, asking `consent` before the server may keep the sync key for it. */
	async addPasskey(consent: () => Promise<boolean>): Promise<Added> {
		const key = this.#key();
		const keys = await deriveKeys(key);
		return addPasskey({
			credentials: navigator.credentials,
			client: syncClient({ origin: this.#origin, credentials: keys }),
			key,
			account: keys.id,
			consent
		});
	}

	/** The account's passkeys, newest first. Throws a `SyncError`. */
	async passkeys(): Promise<readonly ListedPasskey[]> {
		return (await this.#client()).passkeys();
	}

	/** Deletes a passkey, and whatever the server keeps for it. Throws a `SyncError`. */
	async deletePasskey(hash: string): Promise<void> {
		await (await this.#client()).deletePasskey(hash);
	}

	async #client() {
		return syncClient({ origin: this.#origin, credentials: await deriveKeys(this.#key()) });
	}

	/** The sync key a passkey carries, which `join` then links. */
	signInWithPasskey(): Promise<SignedIn> {
		return signInWithPasskey({
			credentials: navigator.credentials,
			client: syncClient({ origin: this.#origin })
		});
	}

	/** Changes the account while no sync runs, then syncs when there is one. */
	async #change(task: () => Promise<void>): Promise<void> {
		const scheduler = this.#scheduler;
		if (!scheduler) throw new Error('sync has not started');
		try {
			await scheduler.alone(task);
		} finally {
			await this.refresh();
		}
		this.problem = null;
		void scheduler.now();
	}

	#key(): string {
		if (this.account.kind !== 'linked') throw new Error('this device has no account');
		return this.account.key;
	}

	#options() {
		return { store: this.#store!, origin: this.#origin };
	}
}

function problemOf(error: unknown): Problem {
	return error instanceof SyncError ? error.code : 'failed';
}

export const session = new Session();
