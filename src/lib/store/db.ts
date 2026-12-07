import {
	openDB,
	type DBSchema,
	type IDBPDatabase,
	type IDBPObjectStore,
	type IDBPTransaction,
	type StoreNames
} from 'idb';
import { randomOwnFace } from '#lib/faces/pick.ts';
import type { PuzzleId } from '#lib/puzzles/index.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import type {
	GameAnalysis,
	GameConflict,
	GameId,
	GameRecord,
	Incoming,
	LocalRecord,
	Outgoing,
	OwnFace,
	PuzzleRecord,
	Reconcile,
	RecordKey,
	RecordSync,
	RoomRecord,
	SetAside,
	Settings,
	SettingsPath,
	SettingsSync,
	Store,
	StoredGame,
	StoredPuzzle,
	SyncAccount,
	SyncRecord
} from './index.ts';
import {
	EXPORT_FORMAT,
	EXPORT_VERSION,
	parseExport,
	parseRecordSync,
	parseSettings,
	type ExportFile
} from './parse.ts';
import {
	SETTINGS_RECORD,
	applySettings,
	changedPaths,
	parseRecordKey,
	recordKey,
	refOf,
	syncedOf,
	tombstone
} from './records.ts';

const DB_NAME = 'caissa';
const DB_VERSION = 6;
const SETTINGS_KEY = 'settings';
const ACCOUNT_KEY = 'account';
/** Each write is announced here, to the app's other tabs. */
const CHANNEL = 'caissa-store';

/** The face every player had until each drew their own. One still stored was never picked. */
const UNPICKED_FACE: OwnFace = { piece: 'bishop', hue: 200, prop: null };

interface Schema extends DBSchema {
	games: { key: string; value: StoredGame; indexes: { createdAt: number } };
	settings: { key: string; value: Settings };
	analyses: { key: string; value: GameAnalysis };
	rooms: { key: string; value: RoomRecord };
	/** Keyed by puzzle id outside the record, since a tombstone holds no puzzle. */
	puzzles: { key: string; value: StoredPuzzle; indexes: { createdAt: number } };
	sync: { key: string; value: RecordSync };
	/** One entry, under `settings`. */
	settingsSync: { key: string; value: SettingsSync };
	setAside: { key: string; value: SetAside };
	conflicts: { key: string; value: GameConflict };
	/** One entry, under `account`, while sync is on. */
	account: { key: string; value: SyncAccount };
}

type Db = IDBPDatabase<Schema>;
type Upgrade = IDBPTransaction<Schema, StoreNames<Schema>[], 'versionchange'>;
type Tx = IDBPTransaction<Schema, StoreNames<Schema>[], 'readwrite'>;
type Writable<Name extends StoreNames<Schema>> = IDBPObjectStore<
	Schema,
	ArrayLike<StoreNames<Schema>>,
	Name,
	'readwrite'
>;

function upgrade(db: Db, oldVersion: number, tx: Upgrade) {
	if (oldVersion < 1) {
		db.createObjectStore('games', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
		db.createObjectStore('settings');
		db.createObjectStore('analyses', { keyPath: 'gameId' });
	}
	if (oldVersion < 2) db.createObjectStore('rooms', { keyPath: 'room' });
	if (oldVersion >= 1 && oldVersion < 3) void drawUnpickedFace(tx);
	if (oldVersion < 4) createPuzzles(db);
	if (oldVersion === 4) void rekeyPuzzles(db, tx);
	if (oldVersion >= 1 && oldVersion < 5) void trimDeletedGames(tx);
	if (oldVersion < 5) {
		db.createObjectStore('sync', { keyPath: 'key' });
		db.createObjectStore('settingsSync');
		db.createObjectStore('setAside', { keyPath: 'name' });
		db.createObjectStore('conflicts', { keyPath: 'id' });
	}
	if (oldVersion < 6) db.createObjectStore('account');
}

function createPuzzles(db: Db) {
	const puzzles = db.createObjectStore('puzzles');
	puzzles.createIndex('createdAt', 'createdAt');
	return puzzles;
}

/** Version 4 kept each puzzle under `puzzle.id`, which a tombstone lacks, and kept tombstones whole. */
async function rekeyPuzzles(db: Db, tx: Upgrade) {
	const records = (await tx.objectStore('puzzles').getAll()) as unknown as PuzzleRecord[];
	db.deleteObjectStore('puzzles');
	const puzzles = createPuzzles(db);
	for (const record of records) {
		const id = record.puzzle.id;
		await puzzles.put(record.deleted ? tombstone(id, record.updatedAt) : record, id);
	}
}

/** Versions before 5 kept a deleted game whole. */
async function trimDeletedGames(tx: Upgrade) {
	let cursor = await tx.objectStore('games').openCursor();
	while (cursor) {
		const game = cursor.value;
		if (game.deleted) await cursor.update(tombstone(game.id, game.updatedAt));
		cursor = await cursor.continue();
	}
}

/** Gives a player who kept the face everyone used to start with one drawn for them. */
async function drawUnpickedFace(tx: Upgrade) {
	const settings = tx.objectStore('settings');
	const saved: Partial<Settings> | undefined = await settings.get(SETTINGS_KEY);
	const face = saved?.face;
	const unpicked =
		!face ||
		(face.piece === UNPICKED_FACE.piece &&
			face.hue === UNPICKED_FACE.hue &&
			face.prop === UNPICKED_FACE.prop);
	if (saved && unpicked)
		await settings.put({ ...saved, face: randomOwnFace() } as Settings, SETTINGS_KEY);
}

/** Counts one more write to the record, which leaves it pending until a push. */
async function bump(sync: Writable<'sync'>, key: RecordKey) {
	const state = await sync.get(key);
	await sync.put({
		key,
		rev: state?.rev ?? null,
		change: (state?.change ?? 0) + 1,
		pushed: state?.pushed ?? 0
	});
}

const NO_SETTINGS_SYNC: SettingsSync = { synced: null, times: {} };

/** Records when each of the synced settings fields changed. */
async function stamp(settingsSync: Writable<'settingsSync'>, paths: SettingsPath[], at: number) {
	const state = (await settingsSync.get(SETTINGS_KEY)) ?? NO_SETTINGS_SYNC;
	const times = { ...state.times };
	for (const path of paths) times[path] = at;
	await settingsSync.put({ ...state, times }, SETTINGS_KEY);
}

/** The settings of a first run, with the player's face drawn. */
const firstSettings = (): Settings => ({ ...DEFAULT_SETTINGS, face: randomOwnFace() });

const gameKey = (id: GameId) => recordKey({ kind: 'game', id });

/** A conflict with this device's version as it is now, should the game have gone on since. */
const withGame = (conflict: GameConflict, game: StoredGame | undefined): GameConflict =>
	game && !game.deleted ? { ...conflict, local: game } : conflict;
const puzzleKey = (id: PuzzleId) => recordKey({ kind: 'puzzle', id });

/** Every store a sync touches, for its transactions. */
const SYNC_STORES: StoreNames<Schema>[] = [
	'games',
	'puzzles',
	'analyses',
	'settings',
	'sync',
	'settingsSync',
	'setAside',
	'conflicts',
	'account'
];

async function settingsSyncOf(tx: Tx): Promise<SettingsSync> {
	return (await tx.objectStore('settingsSync').get(SETTINGS_KEY)) ?? NO_SETTINGS_SYNC;
}

async function stateOf(tx: Tx, key: RecordKey): Promise<RecordSync | undefined> {
	const state = await tx.objectStore('sync').get(key);
	return state === undefined ? undefined : parseRecordSync(state, `sync.${key}`);
}

/** The record under `key` as it syncs, or undefined when the device holds none. */
async function syncRecordOf(tx: Tx, key: RecordKey): Promise<SyncRecord | undefined> {
	const ref = refOf(key);
	if (ref.kind === 'game') {
		const value = await tx.objectStore('games').get(ref.id);
		return value && { kind: 'game', value };
	}
	if (ref.kind === 'puzzle') {
		const value = await tx.objectStore('puzzles').get(ref.id);
		return value && { kind: 'puzzle', value };
	}
	const saved = await tx.objectStore('settings').get(SETTINGS_KEY);
	if (saved === undefined) return undefined;
	const { times } = await settingsSyncOf(tx);
	return {
		kind: 'settings',
		value: { settings: syncedOf(parseSettings(saved, 'settings')), times }
	};
}

/** Writes a record that came from the account, keeping this device's own settings. */
async function writeSyncRecord(tx: Tx, record: SyncRecord) {
	if (record.kind === 'game') {
		await tx.objectStore('games').put(record.value);
		if (record.value.deleted) await tx.objectStore('analyses').delete(record.value.id);
	} else if (record.kind === 'puzzle') {
		const value = record.value;
		await tx.objectStore('puzzles').put(value, value.deleted ? value.id : value.puzzle.id);
	} else {
		const store = tx.objectStore('settings');
		const saved = await store.get(SETTINGS_KEY);
		const before = saved === undefined ? firstSettings() : parseSettings(saved, 'settings');
		const updatedAt = Math.max(Date.now(), before.updatedAt);
		await store.put({ ...before, ...record.value.settings, updatedAt }, SETTINGS_KEY);
	}
}

async function receiveOne(tx: Tx, incoming: Incoming, reconcile: Reconcile): Promise<boolean> {
	const ref = refOf(incoming.key);
	const settingsSync = await settingsSyncOf(tx);
	const local: LocalRecord = {
		record: await syncRecordOf(tx, incoming.key),
		state: await stateOf(tx, incoming.key),
		base: ref.kind === 'settings' ? settingsSync.synced : null,
		conflict: ref.kind === 'game' ? await tx.objectStore('conflicts').get(ref.id) : undefined
	};
	await tx.objectStore('setAside').delete(incoming.name);
	const decided = reconcile(local, incoming);
	if (!decided) return false;
	const { write, pending } = decided;
	if (write) await writeSyncRecord(tx, write);
	if (ref.kind === 'game' && decided.conflict === null)
		await tx.objectStore('conflicts').delete(ref.id);
	if (decided.conflict) await tx.objectStore('conflicts').put(decided.conflict);
	if (incoming.record.kind === 'settings')
		await tx.objectStore('settingsSync').put(
			{
				synced: incoming.record.value,
				times: write?.kind === 'settings' ? write.value.times : settingsSync.times
			},
			SETTINGS_KEY
		);
	const state = local.state ?? { key: incoming.key, rev: null, change: 0, pushed: 0 };
	const change = write && pending ? state.change + 1 : state.change;
	await tx.objectStore('sync').put({
		key: incoming.key,
		rev: decided.rev,
		change: pending ? Math.max(change, state.pushed + 1) : change,
		pushed: pending ? state.pushed : change
	});
	return write !== undefined;
}

let opening: Promise<Store> | undefined;

function connect(): Promise<Db> {
	return openDB<Schema>(DB_NAME, DB_VERSION, {
		upgrade: (db, oldVersion, _newVersion, tx) => upgrade(db, oldVersion, tx),
		// A newer build in another tab needs this connection gone to upgrade.
		blocking(_current, _blocked, event) {
			opening = undefined;
			(event.target as IDBDatabase).close();
		}
	});
}

/** Opens the database once per page; later calls share the connection. */
export function openStore(): Promise<Store> {
	opening ??= connect().then(storeOver);
	return opening;
}

/** Whether the browser has closed `db` under the page: it then refuses every transaction. */
function isClosed(db: Db): boolean {
	try {
		db.transaction('settings');
		return false;
	} catch (error) {
		return error instanceof DOMException && error.name === 'InvalidStateError';
	}
}

/**
 * `target` with each call that fails on a closed connection made once more on a new one.
 * WebKit closes every connection when its storage process exits, which iOS makes it do to
 * Safari in the background, and a page that kept writing to it would lose every write.
 */
function reconnecting<T extends object>(
	target: T,
	current: () => Db,
	reopen: (closed: Db) => Promise<void>
): T {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(target)) {
		if (typeof value === 'function') {
			out[key] = (...args: unknown[]) => {
				const used = current();
				const result: unknown = value(...args);
				if (!(result instanceof Promise)) return result;
				return result.catch(async (error: unknown) => {
					if (!isClosed(used)) throw error;
					await reopen(used);
					return value(...args);
				});
			};
		} else if (value && typeof value === 'object') {
			out[key] = reconnecting(value, current, reopen);
		} else out[key] = value;
	}
	return out as T;
}

/** A UUIDv7: 48 bits of Unix milliseconds, then random bits, so ids sort by creation time. */
export function newGameId(): GameId {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	let ms = Date.now();
	for (let i = 5; i >= 0; i--) {
		bytes[i] = ms % 256;
		ms = Math.floor(ms / 256);
	}
	bytes[6] = (bytes[6]! & 0x0f) | 0x70;
	bytes[8] = (bytes[8]! & 0x3f) | 0x80;
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` as GameId;
}

function storeOver(first: Db): Store {
	let db = first;
	let reopening: Promise<void> | null = null;
	/** Replaces `closed` with a new connection, once however many calls found it closed. */
	function reopen(closed: Db): Promise<void> {
		if (db !== closed) return Promise.resolve();
		reopening ??= connect()
			.then((next) => void (db = next))
			.finally(() => (reopening = null));
		return reopening;
	}

	const listeners = new Set<(keys: readonly RecordKey[]) => void>();
	const channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = (event: MessageEvent<unknown>) => {
		const keys = Array.isArray(event.data)
			? event.data.map(parseRecordKey).filter((key) => key !== undefined)
			: [];
		if (keys.length) for (const listener of listeners) listener(keys);
	};

	function announce(keys: readonly RecordKey[]) {
		if (!keys.length) return;
		for (const listener of listeners) listener(keys);
		channel.postMessage(keys);
	}

	async function remove(id: GameId) {
		const tx = db.transaction(['games', 'analyses', 'sync'], 'readwrite');
		const game = await tx.objectStore('games').get(id);
		const live = game !== undefined && !game.deleted;
		if (live) {
			const updatedAt = Math.max(Date.now(), game.updatedAt + 1);
			await tx.objectStore('games').put(tombstone(id, updatedAt));
			await bump(tx.objectStore('sync'), gameKey(id));
		}
		await tx.objectStore('analyses').delete(id);
		await tx.done;
		if (live) announce([gameKey(id)]);
	}

	const store: Store = {
		games: {
			async get(id) {
				const game = await db.get('games', id);
				return game?.deleted === false ? game : undefined;
			},
			async list({ limit = Infinity } = {}) {
				const out: GameRecord[] = [];
				let cursor = await db
					.transaction('games')
					.store.index('createdAt')
					.openCursor(null, 'prev');
				while (cursor && out.length < limit) {
					const game = cursor.value;
					if (!game.deleted && game.moves.length) out.push(game);
					cursor = await cursor.continue();
				}
				return out;
			},
			async put(game) {
				if (game.moves.length === 0) return remove(game.id);
				const tx = db.transaction(['games', 'sync'], 'readwrite');
				await Promise.all([
					tx.objectStore('games').put(game),
					bump(tx.objectStore('sync'), gameKey(game.id)),
					tx.done
				]);
				announce([gameKey(game.id)]);
			},
			remove
		},
		settings: {
			async get() {
				const tx = db.transaction('settings', 'readwrite');
				const saved = await tx.store.get(SETTINGS_KEY);
				if (saved !== undefined) return parseSettings(saved, 'settings');
				// The first run draws the player's face, and keeps it.
				const first = firstSettings();
				await tx.store.put(first, SETTINGS_KEY);
				await tx.done;
				return first;
			},
			async put(patch) {
				const tx = db.transaction(['settings', 'settingsSync', 'sync'], 'readwrite');
				const saved = await tx.objectStore('settings').get(SETTINGS_KEY);
				const before = saved === undefined ? firstSettings() : parseSettings(saved, 'settings');
				const after = applySettings(before, patch, Date.now());
				const changed = changedPaths(syncedOf(before), syncedOf(after));
				await tx.objectStore('settings').put(after, SETTINGS_KEY);
				if (changed.length) {
					await stamp(tx.objectStore('settingsSync'), changed, after.updatedAt);
					await bump(tx.objectStore('sync'), SETTINGS_RECORD);
				}
				await tx.done;
				announce([SETTINGS_RECORD]);
				return after;
			}
		},
		analyses: {
			get: (id) => db.get('analyses', id),
			async update(id, change) {
				const tx = db.transaction('analyses', 'readwrite');
				await tx.store.put(change(await tx.store.get(id)));
				await tx.done;
			}
		},
		rooms: {
			get: (room) => db.get('rooms', room),
			async list() {
				const rooms = await db.getAll('rooms');
				return rooms.sort((a, b) => b.updatedAt - a.updatedAt);
			},
			async put(room) {
				await db.put('rooms', room);
			},
			async remove(room) {
				await db.delete('rooms', room);
			}
		},
		puzzles: {
			async get(id) {
				const record = await db.get('puzzles', id);
				return record?.deleted === false ? record : undefined;
			},
			async list() {
				const records = await db.getAllFromIndex('puzzles', 'createdAt');
				return records.filter((r) => !r.deleted).reverse();
			},
			async put(record) {
				const id = record.puzzle.id;
				const tx = db.transaction(['puzzles', 'sync'], 'readwrite');
				await Promise.all([
					tx.objectStore('puzzles').put(record, id),
					bump(tx.objectStore('sync'), puzzleKey(id)),
					tx.done
				]);
				announce([puzzleKey(id)]);
			},
			async remove(id) {
				const tx = db.transaction(['puzzles', 'sync'], 'readwrite');
				const record = await tx.objectStore('puzzles').get(id);
				const live = record !== undefined && !record.deleted;
				if (live) {
					const updatedAt = Math.max(Date.now(), record.updatedAt + 1);
					await tx.objectStore('puzzles').put(tombstone(id, updatedAt), id);
					await bump(tx.objectStore('sync'), puzzleKey(id));
				}
				await tx.done;
				if (live) announce([puzzleKey(id)]);
			}
		},
		sync: {
			account: {
				get: () => db.get('account', ACCOUNT_KEY),
				async put(account) {
					await db.put('account', account, ACCOUNT_KEY);
				}
			},
			async signOut() {
				const tx = db.transaction(['account', 'setAside', 'conflicts'], 'readwrite');
				await Promise.all([
					tx.objectStore('account').clear(),
					tx.objectStore('setAside').clear(),
					tx.objectStore('conflicts').clear(),
					tx.done
				]);
			},
			async pending() {
				const states = await db.getAll('sync');
				return states
					.map((state, i) => parseRecordSync(state, `sync[${i}]`))
					.filter((state) => state.change > state.pushed);
			},
			async settings() {
				return (await db.get('settingsSync', SETTINGS_KEY)) ?? NO_SETTINGS_SYNC;
			},
			async outgoing() {
				const tx = db.transaction(SYNC_STORES, 'readwrite') as Tx;
				const out: Outgoing[] = [];
				for (const [i, raw] of (await tx.objectStore('sync').getAll()).entries()) {
					const state = parseRecordSync(raw, `sync[${i}]`);
					if (state.change <= state.pushed) continue;
					const record = await syncRecordOf(tx, state.key);
					if (record) out.push({ state, record });
				}
				await tx.done;
				return out;
			},
			async receive({ incoming, unreadable, seq }, reconcile) {
				const tx = db.transaction(SYNC_STORES, 'readwrite') as Tx;
				const written: RecordKey[] = [];
				for (const one of incoming) if (await receiveOne(tx, one, reconcile)) written.push(one.key);
				for (const record of unreadable) await tx.objectStore('setAside').put(record);
				const account = await tx.objectStore('account').get(ACCOUNT_KEY);
				if (seq !== undefined && account)
					await tx.objectStore('account').put({ ...account, seq }, ACCOUNT_KEY);
				await tx.done;
				announce(written);
			},
			async settle(settled) {
				const tx = db.transaction(SYNC_STORES, 'readwrite') as Tx;
				for (const { key, rev, change, record } of settled) {
					const state = (await stateOf(tx, key)) ?? { key, rev, change, pushed: 0 };
					await tx
						.objectStore('sync')
						.put({ ...state, rev, pushed: Math.max(state.pushed, change) });
					if (record?.kind === 'settings')
						await tx
							.objectStore('settingsSync')
							.put({ ...(await settingsSyncOf(tx)), synced: record.value }, SETTINGS_KEY);
				}
				await tx.done;
			},
			async restart(epoch) {
				const tx = db.transaction(SYNC_STORES, 'readwrite') as Tx;
				const account = await tx.objectStore('account').get(ACCOUNT_KEY);
				if (account)
					await tx.objectStore('account').put({ ...account, epoch, seq: 0 }, ACCOUNT_KEY);
				const sync = tx.objectStore('sync');
				const keys = new Set<RecordKey>([
					...(await sync.getAllKeys()).map((key) => key as RecordKey),
					...(await tx.objectStore('games').getAllKeys()).map((id) => gameKey(id as GameId)),
					...(await tx.objectStore('puzzles').getAllKeys()).map((id) => puzzleKey(id as PuzzleId))
				]);
				if ((await tx.objectStore('settings').count(SETTINGS_KEY)) > 0) keys.add(SETTINGS_RECORD);
				for (const key of keys) {
					const state = await stateOf(tx, key);
					await sync.put({
						key,
						rev: (state?.rev ?? null) === null ? null : 0,
						change: Math.max(state?.change ?? 0, 1),
						pushed: 0
					});
				}
				const settingsSync = await settingsSyncOf(tx);
				await tx.objectStore('settingsSync').put({ ...settingsSync, synced: null }, SETTINGS_KEY);
				await tx.objectStore('setAside').clear();
				await tx.done;
			},
			conflicts: {
				async list() {
					const tx = db.transaction(['conflicts', 'games']);
					const conflicts = await tx.objectStore('conflicts').getAll();
					return Promise.all(
						conflicts.map(async (c) => withGame(c, await tx.objectStore('games').get(c.id)))
					);
				},
				async put(conflict) {
					await db.put('conflicts', conflict);
				},
				async remove(id) {
					await db.delete('conflicts', id);
				},
				async resolve(id, keep) {
					const tx = db.transaction(SYNC_STORES, 'readwrite') as Tx;
					const conflict = await tx.objectStore('conflicts').get(id);
					if (!conflict) return false;
					const game = keep(withGame(conflict, await tx.objectStore('games').get(id)));
					const key = gameKey(id);
					const state = await stateOf(tx, key);
					await tx.objectStore('games').put(game);
					await tx.objectStore('conflicts').delete(id);
					await tx.objectStore('sync').put({
						key,
						rev: conflict.rev,
						change: (state?.change ?? 0) + 1,
						pushed: state?.pushed ?? 0
					});
					await tx.done;
					announce([key]);
					return true;
				}
			},
			setAside: {
				list: () => db.getAll('setAside'),
				async put(record) {
					await db.put('setAside', record);
				},
				async remove(name) {
					await db.delete('setAside', name);
				}
			}
		},
		watch(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		async clear() {
			const tx = db.transaction([...db.objectStoreNames], 'readwrite');
			const [games, puzzles] = await Promise.all([
				tx.objectStore('games').getAllKeys(),
				tx.objectStore('puzzles').getAllKeys()
			]);
			await Promise.all([...tx.objectStoreNames].map((name) => tx.objectStore(name).clear()));
			await tx.done;
			announce([
				...games.map((id) => gameKey(id as GameId)),
				...puzzles.map((id) => puzzleKey(id as PuzzleId)),
				SETTINGS_RECORD
			]);
		},
		async exportAll() {
			const file: ExportFile = {
				format: EXPORT_FORMAT,
				version: EXPORT_VERSION,
				exportedAt: Date.now(),
				games: await db.getAll('games'),
				settings: (await db.get('settings', SETTINGS_KEY)) ?? DEFAULT_SETTINGS,
				puzzles: await db.getAll('puzzles')
			};
			return JSON.stringify(file);
		},
		async importAll(json) {
			const file = parseExport(json);
			const tx = db.transaction(
				['games', 'settings', 'puzzles', 'settingsSync', 'sync'],
				'readwrite'
			);
			const sync = tx.objectStore('sync');
			const written: RecordKey[] = [];
			const games = tx.objectStore('games');
			let played = 0;
			for (const game of file.games) {
				const mine = await games.get(game.id);
				if (!mine || game.updatedAt > mine.updatedAt) {
					await games.put(game);
					await bump(sync, gameKey(game.id));
					written.push(gameKey(game.id));
					played++;
				}
			}
			const puzzles = tx.objectStore('puzzles');
			let solved = 0;
			for (const record of file.puzzles) {
				const id = record.deleted ? record.id : record.puzzle.id;
				const mine = await puzzles.get(id);
				if (!mine || record.updatedAt > mine.updatedAt) {
					await puzzles.put(record, id);
					await bump(sync, puzzleKey(id));
					written.push(puzzleKey(id));
					solved++;
				}
			}
			const settings = tx.objectStore('settings');
			const saved = await settings.get(SETTINGS_KEY);
			const mine = saved === undefined ? DEFAULT_SETTINGS : parseSettings(saved, 'settings');
			if (file.settings.updatedAt > mine.updatedAt) {
				await settings.put(file.settings, SETTINGS_KEY);
				const changed = changedPaths(syncedOf(mine), syncedOf(file.settings));
				if (changed.length) {
					await stamp(tx.objectStore('settingsSync'), changed, file.settings.updatedAt);
					await bump(sync, SETTINGS_RECORD);
				}
				written.push(SETTINGS_RECORD);
			}
			await tx.done;
			announce(written);
			return { games: played, puzzles: solved };
		}
	};
	return reconnecting(store, () => db, reopen);
}
