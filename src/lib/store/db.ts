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
	OwnFace,
	PuzzleRecord,
	RecordKey,
	RecordSync,
	RoomRecord,
	SetAside,
	Settings,
	SettingsPath,
	SettingsSync,
	Store,
	StoredGame,
	StoredPuzzle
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
	syncedOf,
	tombstone
} from './records.ts';

const DB_NAME = 'caissa';
const DB_VERSION = 5;
const SETTINGS_KEY = 'settings';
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
}

type Db = IDBPDatabase<Schema>;
type Upgrade = IDBPTransaction<Schema, StoreNames<Schema>[], 'versionchange'>;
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
const puzzleKey = (id: PuzzleId) => recordKey({ kind: 'puzzle', id });

let opening: Promise<Store> | undefined;

/** Opens the database once per page; later calls share the connection. */
export function openStore(): Promise<Store> {
	opening ??= openDB<Schema>(DB_NAME, DB_VERSION, {
		upgrade: (db, oldVersion, _newVersion, tx) => upgrade(db, oldVersion, tx),
		// A newer build in another tab needs this connection gone to upgrade.
		blocking(_current, _blocked, event) {
			opening = undefined;
			(event.target as IDBDatabase).close();
		}
	}).then(storeOver);
	return opening;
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

function storeOver(db: Db): Store {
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

	return {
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
			async put(analysis) {
				await db.put('analyses', analysis);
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
			async pending() {
				const states = await db.getAll('sync');
				return states
					.map((state, i) => parseRecordSync(state, `sync[${i}]`))
					.filter((state) => state.change > state.pushed);
			},
			async settings() {
				return (await db.get('settingsSync', SETTINGS_KEY)) ?? NO_SETTINGS_SYNC;
			},
			conflicts: {
				list: () => db.getAll('conflicts'),
				async put(conflict) {
					await db.put('conflicts', conflict);
				},
				async remove(id) {
					await db.delete('conflicts', id);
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
}
