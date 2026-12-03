import {
	openDB,
	type DBSchema,
	type IDBPDatabase,
	type IDBPTransaction,
	type StoreNames
} from 'idb';
import { randomOwnFace } from '#lib/faces/pick.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import type {
	GameAnalysis,
	GameId,
	GameRecord,
	OwnFace,
	PuzzleRecord,
	RoomRecord,
	Settings,
	Store
} from './index.ts';
import {
	EXPORT_FORMAT,
	EXPORT_VERSION,
	parseExport,
	parseSettings,
	type ExportFile
} from './parse.ts';

const DB_NAME = 'caissa';
const DB_VERSION = 4;
const SETTINGS_KEY = 'settings';

/** The face every player had until each drew their own. One still stored was never picked. */
const UNPICKED_FACE: OwnFace = { piece: 'bishop', hue: 200, prop: null };

interface Schema extends DBSchema {
	games: { key: string; value: GameRecord; indexes: { createdAt: number } };
	settings: { key: string; value: Settings };
	analyses: { key: string; value: GameAnalysis };
	rooms: { key: string; value: RoomRecord };
	puzzles: { key: string; value: PuzzleRecord; indexes: { createdAt: number } };
}

type Db = IDBPDatabase<Schema>;
type Upgrade = IDBPTransaction<Schema, StoreNames<Schema>[], 'versionchange'>;

function upgrade(db: Db, oldVersion: number, tx: Upgrade) {
	if (oldVersion < 1) {
		db.createObjectStore('games', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
		db.createObjectStore('settings');
		db.createObjectStore('analyses', { keyPath: 'gameId' });
	}
	if (oldVersion < 2) db.createObjectStore('rooms', { keyPath: 'room' });
	if (oldVersion >= 1 && oldVersion < 3) void drawUnpickedFace(tx);
	if (oldVersion < 4)
		db.createObjectStore('puzzles', { keyPath: 'puzzle.id' }).createIndex('createdAt', 'createdAt');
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
	const live = <T extends { deleted: boolean }>(record: T | undefined) =>
		record?.deleted ? undefined : record;

	async function remove(id: GameId) {
		const tx = db.transaction(['games', 'analyses'], 'readwrite');
		const game = await tx.objectStore('games').get(id);
		if (game && !game.deleted) {
			const updatedAt = Math.max(Date.now(), game.updatedAt + 1);
			await tx.objectStore('games').put({ ...game, deleted: true, updatedAt });
		}
		await tx.objectStore('analyses').delete(id);
		await tx.done;
	}

	return {
		games: {
			async get(id) {
				return live(await db.get('games', id));
			},
			async list({ limit = Infinity } = {}) {
				const out: GameRecord[] = [];
				let cursor = await db
					.transaction('games')
					.store.index('createdAt')
					.openCursor(null, 'prev');
				while (cursor && out.length < limit) {
					if (!cursor.value.deleted && cursor.value.moves.length) out.push(cursor.value);
					cursor = await cursor.continue();
				}
				return out;
			},
			async put(game) {
				if (game.moves.length === 0) return remove(game.id);
				await db.put('games', game);
			},
			remove
		},
		settings: {
			async get() {
				const tx = db.transaction('settings', 'readwrite');
				const saved = await tx.store.get(SETTINGS_KEY);
				if (saved !== undefined) return parseSettings(saved, 'settings');
				// The first run draws the player's face, and keeps it.
				const first = { ...DEFAULT_SETTINGS, face: randomOwnFace() };
				await tx.store.put(first, SETTINGS_KEY);
				await tx.done;
				return first;
			},
			async put(settings) {
				await db.put('settings', settings, SETTINGS_KEY);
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
				return live(await db.get('puzzles', id));
			},
			async list() {
				const records = await db.getAllFromIndex('puzzles', 'createdAt');
				return records.filter((r) => !r.deleted).reverse();
			},
			async put(record) {
				await db.put('puzzles', record);
			},
			async remove(id) {
				const tx = db.transaction('puzzles', 'readwrite');
				const record = await tx.store.get(id);
				if (record && !record.deleted) {
					const updatedAt = Math.max(Date.now(), record.updatedAt + 1);
					await tx.store.put({ ...record, deleted: true, updatedAt });
				}
				await tx.done;
			}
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
			const tx = db.transaction(['games', 'settings', 'puzzles'], 'readwrite');
			const games = tx.objectStore('games');
			let written = 0;
			for (const game of file.games) {
				const mine = await games.get(game.id);
				if (!mine || game.updatedAt > mine.updatedAt) {
					await games.put(game);
					written++;
				}
			}
			const puzzles = tx.objectStore('puzzles');
			let solved = 0;
			for (const record of file.puzzles) {
				const mine = await puzzles.get(record.puzzle.id);
				if (!mine || record.updatedAt > mine.updatedAt) {
					await puzzles.put(record);
					solved++;
				}
			}
			const settings = tx.objectStore('settings');
			const mine = await settings.get(SETTINGS_KEY);
			if (file.settings.updatedAt > (mine?.updatedAt ?? DEFAULT_SETTINGS.updatedAt)) {
				await settings.put(file.settings, SETTINGS_KEY);
			}
			await tx.done;
			return { games: written, puzzles: solved };
		}
	};
}
