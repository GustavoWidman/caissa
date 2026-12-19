import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { describe, expect, it, vi } from 'vitest';
import { PIECE_SETS } from '#lib/board/themes.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import { OWN_FACES } from '#lib/faces/pick.ts';
import { played, puzzleAt } from '#lib/puzzles/fixtures.ts';
import type { PuzzleId } from '#lib/puzzles/index.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import { game } from './fixtures.ts';
import type { GameId, OwnFace, PieceSetId, PuzzleRecord, RoomRecord, Store } from './index.ts';
import { ImportError, parseExport } from './parse.ts';

async function launch() {
	vi.resetModules();
	const mod = await import('./index.ts');
	return { ...mod, store: await mod.openStore() };
}

function device() {
	globalThis.indexedDB = new IDBFactory();
	return launch();
}

async function snapshot(store: Store) {
	const { exportedAt: _, ...data } = JSON.parse(await store.exportAll());
	return data;
}

describe('games', () => {
	it('lists the newest game first and honours the limit', async () => {
		const { store } = await device();
		await store.games.put(game({ id: 'old', createdAt: 1 }));
		await store.games.put(game({ id: 'new', createdAt: 3 }));
		await store.games.put(game({ id: 'mid', createdAt: 2 }));

		expect((await store.games.list()).map((g) => g.id)).toEqual(['new', 'mid', 'old']);
		expect((await store.games.list({ limit: 2 })).map((g) => g.id)).toEqual(['new', 'mid']);
		expect(await store.games.get('mid' as GameId)).toEqual(game({ id: 'mid', createdAt: 2 }));
	});

	it('hides a removed game but keeps its id and time in the export', async () => {
		const { store } = await device();
		await store.games.put(game({ id: 'a', updatedAt: 5 }));
		await store.games.put(game({ id: 'b' }));
		await store.games.remove('a' as GameId);

		expect(await store.games.get('a' as GameId)).toBeUndefined();
		expect((await store.games.list()).map((g) => g.id)).toEqual(['b']);
		const exported = (await snapshot(store)).games.find((g: { id: string }) => g.id === 'a');
		expect(exported).toEqual({ id: 'a', deleted: true, updatedAt: expect.any(Number) });
		expect(exported.updatedAt).toBeGreaterThan(5);
	});

	it('keeps no game without moves, and drops one whose moves were all taken back', async () => {
		const { store } = await device();
		await store.games.put(game({ id: 'fresh', moves: [], result: null }));
		expect(await store.games.get('fresh' as GameId)).toBeUndefined();
		expect((await snapshot(store)).games).toEqual([]);

		await store.games.put(game({ id: 'played', result: null }));
		await store.games.put(game({ id: 'played', moves: [], result: null, updatedAt: 2_000 }));
		expect(await store.games.get('played' as GameId)).toBeUndefined();
		expect(await store.games.list()).toEqual([]);

		const again = game({ id: 'played', moves: ['d2d4'] as Uci[], result: null, updatedAt: 9e12 });
		await store.games.put(again);
		expect(await store.games.get('played' as GameId)).toEqual(again);
	});

	it('lists no game saved without moves', async () => {
		const { store } = await device();
		const file = JSON.parse(await store.exportAll());
		file.games = [game({ id: 'empty', moves: [], result: null }), game({ id: 'played' })];
		await store.importAll(JSON.stringify(file));
		expect((await store.games.list()).map((g) => g.id)).toEqual(['played']);
	});

	it('gives time-ordered UUIDv7 ids', async () => {
		const { newGameId } = await device();
		const first = newGameId();
		await new Promise((r) => setTimeout(r, 2));
		const second = newGameId();
		expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(second > first).toBe(true);
	});
});

describe('analyses', () => {
	it('stores what each change makes of the stored analysis, and drops it with its game', async () => {
		const { store } = await device();
		const id = 'a' as GameId;
		await store.games.put(game({ id }));
		const entry = (cp: number) => ({
			fen: 'f' as Fen,
			depth: 18,
			score: { kind: 'cp', cp } as const,
			lines: []
		});
		const seen: unknown[] = [];
		const add = (cp: number) =>
			store.analyses.update(id, (stored) => {
				seen.push(stored?.evals.length);
				return {
					gameId: id,
					engine: 'e',
					depth: 18,
					evals: [...(stored?.evals ?? []), entry(cp)]
				};
			});
		await Promise.all([add(1), add(2)]);
		expect(seen).toEqual([undefined, 1]);
		expect((await store.analyses.get(id))?.evals).toEqual([entry(1), entry(2)]);
		await store.games.remove(id);
		expect(await store.analyses.get(id)).toBeUndefined();
	});
});

describe('export and import', () => {
	it('round-trips games, tombstones and settings to another device', async () => {
		const a = await device();
		await a.store.games.put(game({ id: 'kept', createdAt: 2 }));
		await a.store.games.put(game({ id: 'gone', createdAt: 1 }));
		await a.store.games.remove('gone' as GameId);
		await a.store.settings.put({ playerName: 'Ana' });
		const file = await a.store.exportAll();

		const b = await device();
		expect(await b.store.importAll(file)).toEqual({ games: 2, puzzles: 0 });
		expect(await snapshot(b.store)).toEqual(await snapshot(a.store));
		expect((await b.store.settings.get()).playerName).toBe('Ana');
	});

	it('changes nothing when the same file is imported twice', async () => {
		const { store } = await device();
		await store.games.put(game({ id: 'a' }));
		const file = await store.exportAll();
		const before = await snapshot(store);

		expect(await store.importAll(file)).toEqual({ games: 0, puzzles: 0 });
		expect(await store.importAll(file)).toEqual({ games: 0, puzzles: 0 });
		expect(await snapshot(store)).toEqual(before);
	});

	it('never lets an older copy overwrite a newer record', async () => {
		const { store } = await device();
		await store.games.put(game({ id: 'a', updatedAt: 1, moves: [] }));
		await store.settings.put({ playerName: 'Old' });
		const stale = await store.exportAll();
		await store.games.put(game({ id: 'a', updatedAt: 2 }));
		await store.settings.put({ playerName: 'New' });
		await store.games.remove('a' as GameId);

		await store.importAll(stale);

		expect(await store.games.get('a' as GameId)).toBeUndefined();
		expect((await store.settings.get()).playerName).toBe('New');
	});

	it.each([
		['text that is not JSON', 'not json {'],
		['JSON from another app', JSON.stringify({ format: 'other', version: 1 })],
		[
			'a file from a newer version',
			JSON.stringify({ format: 'caissa', version: 99, exportedAt: 0, games: [], settings: {} })
		]
	])('rejects %s and keeps the data', async (_, file) => {
		const { store, ImportError } = await device();
		await store.games.put(game({ id: 'a' }));
		const before = await snapshot(store);

		await expect(store.importAll(file)).rejects.toBeInstanceOf(ImportError);
		expect(await snapshot(store)).toEqual(before);
	});

	it('reads a file of version 1, which kept each deleted game and puzzle whole', () => {
		const file = {
			format: 'caissa',
			version: 1,
			exportedAt: 9,
			games: [{ ...game({ id: 'gone', updatedAt: 7 }), deleted: true }],
			settings: DEFAULT_SETTINGS,
			puzzles: [{ ...played(puzzleAt('q', 1500), false, 4), deleted: true }]
		};
		const { games, puzzles } = parseExport(JSON.stringify(file));
		expect(games).toEqual([{ id: 'gone', deleted: true, updatedAt: 7 }]);
		expect(puzzles).toEqual([{ id: 'q', deleted: true, updatedAt: 4 }]);
	});

	it('rejects the whole file when one record is malformed', async () => {
		const { store, ImportError } = await device();
		await store.games.put(game({ id: 'a' }));
		const before = await snapshot(store);
		const file = JSON.parse(await store.exportAll());
		file.games.push(game({ id: 'new', updatedAt: 9 }));
		file.games.push({ ...game({ id: 'bad', updatedAt: 9 }), moves: ['e2e4', 'castle'] });

		const error = await store.importAll(JSON.stringify(file)).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ImportError);
		expect((error as InstanceType<typeof ImportError>).path).toBe('games[2].moves[1]');
		expect(await snapshot(store)).toEqual(before);
	});
});

describe('settings', () => {
	it('starts from the defaults with a face drawn at random, and keeps it', async () => {
		vi.spyOn(Math, 'random').mockReturnValue(0.5);
		const { store } = await device();
		const drawn = OWN_FACES[Math.floor(OWN_FACES.length / 2)];
		expect(await store.settings.get()).toEqual({ ...DEFAULT_SETTINGS, face: drawn });
		vi.mocked(Math.random).mockReturnValue(0);
		expect((await store.settings.get()).face).toEqual(drawn);
		await expect((await launch()).store.settings.get()).resolves.toMatchObject({ face: drawn });
		vi.restoreAllMocks();
	});

	it('draws different players different faces', async () => {
		const faces = new Set<string>();
		for (let i = 0; i < 8; i++) {
			const { store } = await device();
			faces.add(JSON.stringify((await store.settings.get()).face));
		}
		expect(faces.size).toBeGreaterThan(1);
	});

	describe('from a database where every player started with the same face', () => {
		const UNPICKED: OwnFace = { piece: 'bishop', hue: 200, prop: null };
		const FIRST = OWN_FACES[0];

		/** A device whose store an older version wrote, before faces were drawn. */
		async function older(settings: Record<string, unknown> | null) {
			globalThis.indexedDB = new IDBFactory();
			const db = await openDB('caissa', 2, {
				upgrade(db) {
					db.createObjectStore('games', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
					db.createObjectStore('settings');
					db.createObjectStore('analyses', { keyPath: 'gameId' });
					db.createObjectStore('rooms', { keyPath: 'room' });
				}
			});
			if (settings) await db.put('settings', settings, 'settings');
			db.close();
			vi.spyOn(Math, 'random').mockReturnValue(0);
			const launched = await launch();
			await launched.store.settings.get();
			vi.restoreAllMocks();
			return launched;
		}

		it('draws a face once for a player who kept that one', async () => {
			const { store } = await older({ ...DEFAULT_SETTINGS, face: UNPICKED, playerName: 'Ana' });
			expect(await store.settings.get()).toMatchObject({ playerName: 'Ana', face: FIRST });
			await expect((await launch()).store.settings.get()).resolves.toMatchObject({ face: FIRST });
		});

		it('draws one for a player whose settings predate faces or were never saved', async () => {
			for (const saved of [{ updatedAt: 3, playerName: 'Ana' }, null]) {
				const { store } = await older(saved);
				expect((await store.settings.get()).face).toEqual(FIRST);
			}
		});

		it('keeps a face the player picked', async () => {
			const face = { piece: 'knight', hue: 30, prop: 'beret' };
			const { store } = await older({ ...DEFAULT_SETTINGS, face });
			expect((await store.settings.get()).face).toEqual(face);
		});

		it('keeps that face when the player picks it after the draw', async () => {
			const { store } = await older({ ...DEFAULT_SETTINGS, face: UNPICKED });
			await store.settings.put({ ...(await store.settings.get()), face: UNPICKED });
			await expect((await launch()).store.settings.get()).resolves.toMatchObject({
				face: UNPICKED
			});
		});
	});

	it('fills fields an older version did not save from the defaults', async () => {
		const { store } = await device();
		const db = await openDB('caissa');
		await db.put(
			'settings',
			{ updatedAt: 3, playerName: 'Ana', sound: { volume: 0.2 } },
			'settings'
		);
		db.close();

		expect(await store.settings.get()).toEqual({
			...DEFAULT_SETTINGS,
			updatedAt: 3,
			playerName: 'Ana',
			sound: { ...DEFAULT_SETTINGS.sound, volume: 0.2 }
		});
	});

	it('round-trips every piece set through an export', async () => {
		for (const pieces of Object.keys(PIECE_SETS) as PieceSetId[]) {
			const settings = { ...DEFAULT_SETTINGS, updatedAt: 9, pieces };
			const file = { format: 'caissa', version: 1, exportedAt: 9, games: [], settings };
			expect(parseExport(JSON.stringify(file)).settings.pieces).toBe(pieces);
		}
	});

	it('round-trips the draw key through an export and refuses an unknown one', () => {
		const file = (drawKey: string) =>
			JSON.stringify({
				format: 'caissa',
				version: 1,
				exportedAt: 9,
				games: [],
				settings: { ...DEFAULT_SETTINGS, drawKey }
			});
		expect(parseExport(file('meta')).settings.drawKey).toBe('meta');
		expect(parseExport(file('off')).settings.drawKey).toBe('off');
		expect(() => parseExport(file('hyper'))).toThrow(ImportError);
	});

	it('round-trips your face through an export and refuses an unknown prop', () => {
		const file = (face: unknown) =>
			JSON.stringify({
				format: 'caissa',
				version: 1,
				exportedAt: 9,
				games: [],
				settings: { ...DEFAULT_SETTINGS, face }
			});
		const face = { piece: 'knight', hue: 30, prop: 'beret' };
		expect(parseExport(file(face)).settings.face).toEqual(face);
		expect(parseExport(file({ piece: 'rook', hue: -20 })).settings.face).toEqual({
			piece: 'rook',
			hue: 340,
			prop: null
		});
		expect(() => parseExport(file({ ...face, prop: 'jetpack' }))).toThrow(ImportError);
	});

	it('swaps a piece set the app no longer ships for the default', async () => {
		const { store } = await device();
		const db = await openDB('caissa');
		await db.put('settings', { ...DEFAULT_SETTINGS, pieces: 'celtic' }, 'settings');
		db.close();

		expect((await store.settings.get()).pieces).toBe(DEFAULT_SETTINGS.pieces);
	});

	it('loads at startup and saves every update', async () => {
		await device();
		const first = await import('./settings.svelte.ts');
		await first.initSettings();
		first.settings.update({ board: 'walnut' });
		await vi.waitFor(async () => {
			const { store } = await launch();
			expect((await store.settings.get()).board).toBe('walnut');
		});

		await launch();
		const second = await import('./settings.svelte.ts');
		expect(second.settings.current.board).toBe('green');
		await second.initSettings();
		expect(second.settings.current.board).toBe('walnut');
	});

	/** The app's settings in one tab, and stores that write the same database from elsewhere. */
	async function tab() {
		await device();
		const state = await import('./settings.svelte.ts');
		await state.initSettings();
		const own = await (await import('./index.ts')).openStore();
		const other = (await launch()).store;
		return {
			settings: state.settings,
			writers: { 'a sync in this tab': own, 'another tab': other }
		};
	}

	it.each(['a sync in this tab', 'another tab'] as const)(
		'reloads when %s changes the stored settings',
		async (writer) => {
			const { settings, writers } = await tab();
			await writers[writer].settings.put({ board: 'walnut', assists: { evalBar: true } });
			await vi.waitFor(() =>
				expect(settings.current).toMatchObject({ board: 'walnut', assists: { evalBar: true } })
			);
		}
	);

	it.each(['a sync in this tab', 'another tab'] as const)(
		'keeps what %s wrote to the stored settings through the next update',
		async (writer) => {
			const { settings, writers } = await tab();
			await writers[writer].settings.put({ board: 'walnut', assists: { evalBar: true } });
			// A screen passes every assist it shows, the stale `evalBar: false` included.
			settings.update({ theme: 'dark', assists: { ...settings.current.assists, hints: false } });

			const expected = { board: 'walnut', theme: 'dark', assists: { evalBar: true, hints: false } };
			await vi.waitFor(async () => {
				expect(await (await launch()).store.settings.get()).toMatchObject(expected);
				expect(settings.current).toMatchObject(expected);
			});
		}
	);
});

describe('change tracking', () => {
	const pendingKeys = async (store: Store) =>
		(await store.sync.pending()).map((state) => state.key).sort();
	const puzzle = (id: string, at: number) => played(puzzleAt(id, 1500), true, at);

	it('leaves each written game, puzzle and settings change pending', async () => {
		const { store } = await device();
		expect(await store.sync.pending()).toEqual([]);
		await store.games.put(game({ id: 'a' }));
		await store.puzzles.put(puzzle('p', 1));
		await store.settings.put({ board: 'blue' });
		expect(await store.sync.pending()).toEqual([
			{ key: 'game:a', rev: null, change: 1, pushed: 0 },
			{ key: 'puzzle:p', rev: null, change: 1, pushed: 0 },
			{ key: 'settings:settings', rev: null, change: 1, pushed: 0 }
		]);
	});

	it('counts every write, removals included', async () => {
		const { store } = await device();
		await store.games.put(game({ id: 'a', result: null }));
		await store.games.put(game({ id: 'a' }));
		await store.games.remove('a' as GameId);
		await store.games.remove('a' as GameId);
		await store.puzzles.put(puzzle('p', 1));
		await store.puzzles.remove('p' as PuzzleId);
		expect(await store.sync.pending()).toEqual([
			{ key: 'game:a', rev: null, change: 3, pushed: 0 },
			{ key: 'puzzle:p', rev: null, change: 2, pushed: 0 }
		]);
	});

	it('leaves nothing pending for a removal of a record it never held', async () => {
		const { store } = await device();
		await store.games.remove('nothing' as GameId);
		await store.games.put(game({ id: 'empty', moves: [], result: null }));
		await store.puzzles.remove('nothing' as PuzzleId);
		expect(await store.sync.pending()).toEqual([]);
	});

	it('leaves each imported record pending', async () => {
		const a = await device();
		await a.store.games.put(game({ id: 'kept' }));
		await a.store.games.put(game({ id: 'gone' }));
		await a.store.games.remove('gone' as GameId);
		await a.store.puzzles.put(puzzle('p', 1));
		await a.store.settings.put({ playerName: 'Ana' });
		const b = await device();
		await b.store.importAll(await a.store.exportAll());
		expect(await pendingKeys(b.store)).toEqual([
			'game:gone',
			'game:kept',
			'puzzle:p',
			'settings:settings'
		]);
	});

	it('keeps the sound and the draw key on the device', async () => {
		const { store } = await device();
		const sound = { enabled: false, volume: 0.1, theme: 'glass' } as const;
		await store.settings.put({ sound, drawKey: 'shift' });
		expect(await store.sync.pending()).toEqual([]);
		expect(await store.sync.settings()).toEqual({ synced: null, times: {} });
		expect(await store.settings.get()).toMatchObject({ sound, drawKey: 'shift' });
	});

	it('records when each synced field changed, an assist at a time', async () => {
		const { store } = await device();
		vi.spyOn(Date, 'now').mockReturnValue(1_000);
		await store.settings.put({ board: 'blue', assists: { evalBar: true } });
		vi.mocked(Date.now).mockReturnValue(2_000);
		await store.settings.put({ board: 'blue', assists: { hints: false } });
		vi.restoreAllMocks();
		expect((await store.sync.settings()).times).toEqual({
			board: 1_000,
			'assists.evalBar': 1_000,
			'assists.hints': 2_000
		});
	});

	it('keeps conflicts and records set aside across launches', async () => {
		const { store } = await device();
		const local = game({ id: 'g', result: null });
		const remote = game({ id: 'g', moves: ['d2d4'] as Uci[] });
		await store.sync.conflicts.put({ id: 'g' as GameId, local, remote, rev: 4 });
		await store.sync.setAside.put({ name: 'n1', rev: 2, blob: new Uint8Array([1, 2, 3]) });

		const later = (await launch()).store;
		expect(await later.sync.conflicts.list()).toEqual([{ id: 'g', local, remote, rev: 4 }]);
		expect(await later.sync.setAside.list()).toEqual([
			{ name: 'n1', rev: 2, blob: new Uint8Array([1, 2, 3]) }
		]);
		await later.sync.conflicts.remove('g' as GameId);
		await later.sync.setAside.remove('n1');
		expect(await later.sync.conflicts.list()).toEqual([]);
		expect(await later.sync.setAside.list()).toEqual([]);
	});

	it('signs out, forgetting the account’s own records and keeping the device’s', async () => {
		const { store } = await device();
		await store.games.put(game({ id: 'g' }));
		await store.sync.account.put({ key: 'k', epoch: null, seq: 0 });
		await store.sync.setAside.put({ name: 'n1', rev: 2, blob: new Uint8Array([1]) });
		const kept = game({ id: 'g' });
		await store.sync.conflicts.put({ id: 'g' as GameId, local: kept, remote: kept, rev: 1 });

		await store.sync.signOut();
		expect(await store.sync.account.get()).toBeUndefined();
		expect(await store.sync.setAside.list()).toEqual([]);
		expect(await store.sync.conflicts.list()).toEqual([]);
		expect((await store.games.list()).map((g) => g.id)).toEqual(['g']);
	});

	it('announces each write in this tab and to the others', async () => {
		const a = await device();
		const b = await launch();
		const here: string[][] = [];
		const there: string[][] = [];
		a.store.watch((keys) => here.push([...keys]));
		const stop = b.store.watch((keys) => there.push([...keys]));

		await a.store.games.put(game({ id: 'g' }));
		await a.store.puzzles.remove('nothing' as PuzzleId);
		expect(here).toEqual([['game:g']]);
		await vi.waitFor(() => expect(there).toEqual([['game:g']]));

		stop();
		await a.store.settings.put({ board: 'blue' });
		expect(here).toEqual([['game:g'], ['settings:settings']]);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(there).toEqual([['game:g']]);
	});
});

describe('a database of version 4', () => {
	async function version4() {
		globalThis.indexedDB = new IDBFactory();
		const db = await openDB('caissa', 4, {
			upgrade(db) {
				db.createObjectStore('games', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
				db.createObjectStore('settings');
				db.createObjectStore('analyses', { keyPath: 'gameId' });
				db.createObjectStore('rooms', { keyPath: 'room' });
				db.createObjectStore('puzzles', { keyPath: 'puzzle.id' }).createIndex(
					'createdAt',
					'createdAt'
				);
			}
		});
		await db.put('games', game({ id: 'kept' }));
		await db.put('games', { ...game({ id: 'gone', updatedAt: 7 }), deleted: true });
		await db.put('puzzles', played(puzzleAt('p', 1500), true, 3));
		await db.put('puzzles', { ...played(puzzleAt('q', 1500), false, 4), deleted: true });
		await db.put('settings', { ...DEFAULT_SETTINGS, playerName: 'Ana', updatedAt: 4 }, 'settings');
		db.close();
		return launch();
	}

	it('keeps every game, puzzle and setting, and each deletion as its id and time', async () => {
		const { store } = await version4();
		expect(await store.games.list()).toEqual([game({ id: 'kept' })]);
		expect(await store.puzzles.list()).toEqual([played(puzzleAt('p', 1500), true, 3)]);
		expect((await store.settings.get()).playerName).toBe('Ana');
		const { games, puzzles } = await snapshot(store);
		expect(games).toContainEqual({ id: 'gone', deleted: true, updatedAt: 7 });
		expect(puzzles).toContainEqual({ id: 'q', deleted: true, updatedAt: 4 });
		const db = await openDB('caissa');
		expect(db.version).toBe(6);
		db.close();
	});

	it('takes new writes, and counts none of the records it kept as changed', async () => {
		const { store } = await version4();
		expect(await store.sync.pending()).toEqual([]);
		await store.puzzles.remove('p' as PuzzleId);
		await store.puzzles.put(played(puzzleAt('r', 1500), true, 5));
		expect((await store.puzzles.list()).map((r) => r.puzzle.id)).toEqual(['r']);
		expect((await store.sync.pending()).map((state) => state.key)).toEqual([
			'puzzle:p',
			'puzzle:r'
		]);
	});
});

describe('friend games', () => {
	const friendly = game({
		id: 'friend',
		white: { kind: 'friend', name: 'Bo' },
		black: { kind: 'human', name: 'You' },
		assists: { ...DEFAULT_SETTINGS.assists, coach: false, hints: false, takebacks: false },
		aids: {
			white: { ...DEFAULT_SETTINGS.assists, evalBar: true },
			black: { ...DEFAULT_SETTINGS.assists, coach: false, hints: false, takebacks: false }
		},
		result: { winner: 'black', termination: 'abandoned' }
	});

	it('round-trips the opponent and each side aids through an export', async () => {
		const a = await device();
		await a.store.games.put(friendly);
		const b = await device();
		await b.store.importAll(await a.store.exportAll());
		expect(await b.store.games.get('friend' as GameId)).toEqual(friendly);
	});

	it('reads a game saved before aids were recorded per side', () => {
		const { aids: _, ...older } = friendly;
		const file = {
			format: 'caissa',
			version: 1,
			exportedAt: 1,
			games: [older],
			settings: DEFAULT_SETTINGS
		};
		expect(parseExport(JSON.stringify(file)).games[0]).not.toHaveProperty('aids');
	});

	it('round-trips the face the friend picked', async () => {
		const faced = {
			...friendly,
			id: 'faced' as GameId,
			white: {
				kind: 'friend' as const,
				name: 'Bo',
				face: { piece: 'rook' as const, hue: 200, prop: 'scarf' as const }
			}
		};
		const a = await device();
		await a.store.games.put(faced);
		const b = await device();
		await b.store.importAll(await a.store.exportAll());
		expect(await b.store.games.get('faced' as GameId)).toEqual(faced);
	});

	it('leaves the rating alone', async () => {
		const { playerRating } = await import('./rating.ts');
		const unaided = { ...friendly, assists: { ...friendly.assists }, aids: undefined };
		expect(playerRating([unaided]).games).toBe(0);
	});
});

describe('rooms', () => {
	const room = (name: string, updatedAt: number): RoomRecord => ({
		room: name,
		key: 'k'.repeat(43),
		role: 'host',
		terms: null,
		kept: null,
		updatedAt
	});

	it('keeps rooms newest first and forgets a removed one', async () => {
		const { store } = await device();
		await store.rooms.put(room('older-room', 1));
		await store.rooms.put(room('newer-room', 2));
		expect((await store.rooms.list()).map((r) => r.room)).toEqual(['newer-room', 'older-room']);
		await store.rooms.remove('older-room');
		expect(await store.rooms.get('older-room')).toBeUndefined();
		expect(await store.rooms.get('newer-room')).toEqual(room('newer-room', 2));
	});

	it('keeps a room after the browser closed the connection under the page', async () => {
		// WebKit closes every connection when its storage process exits, as iOS makes it do to
		// Safari in the background; a page that opens another can write again.
		const factory = new IDBFactory();
		const connections: IDBDatabase[] = [];
		const open = factory.open.bind(factory);
		factory.open = (name, version) => {
			const request = open(name, version);
			request.addEventListener('success', () => connections.push(request.result));
			return request;
		};
		globalThis.indexedDB = factory;
		const { store } = await launch();
		await store.rooms.put(room('before', 1));
		for (const connection of connections) connection.close();
		await store.rooms.put(room('after', 2));
		expect((await store.rooms.list()).map((r) => r.room)).toEqual(['after', 'before']);
	});

	it('leaves rooms and their keys out of an export', async () => {
		const { store } = await device();
		await store.rooms.put(room('secret-room', 1));
		expect(await store.exportAll()).not.toContain('secret-room');
	});

	it('adds the rooms to a database from before them, keeping its games', async () => {
		globalThis.indexedDB = new IDBFactory();
		const old = await openDB('caissa', 1, {
			upgrade(db) {
				db.createObjectStore('games', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
				db.createObjectStore('settings');
				db.createObjectStore('analyses', { keyPath: 'gameId' });
			}
		});
		await old.put('games', game({ id: 'kept' }));
		old.close();
		const { store } = await launch();
		expect(await store.games.get('kept' as GameId)).toEqual(game({ id: 'kept' }));
		await store.rooms.put(room('new-room', 1));
		expect(await store.rooms.get('new-room')).toEqual(room('new-room', 1));
	});
});

describe('puzzles', () => {
	const record = (id: string, at: number, extra: Partial<PuzzleRecord> = {}) =>
		played(puzzleAt(id, 1500, ['fork']), true, at, extra);

	/** A device whose store version 3 wrote, before puzzles, with a game and settings. */
	async function beforePuzzles() {
		globalThis.indexedDB = new IDBFactory();
		const db = await openDB('caissa', 3, {
			upgrade(db) {
				db.createObjectStore('games', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
				db.createObjectStore('settings');
				db.createObjectStore('analyses', { keyPath: 'gameId' });
				db.createObjectStore('rooms', { keyPath: 'room' });
			}
		});
		await db.put('games', game({ id: 'kept' }));
		await db.put('settings', { ...DEFAULT_SETTINGS, playerName: 'Ana', updatedAt: 4 }, 'settings');
		db.close();
		return launch();
	}

	it('adds the puzzles to a database from before them, keeping its games and settings', async () => {
		const { store } = await beforePuzzles();
		expect(await store.games.get('kept' as GameId)).toEqual(game({ id: 'kept' }));
		expect((await store.settings.get()).playerName).toBe('Ana');
		expect(await store.puzzles.list()).toEqual([]);
		await store.puzzles.put(record('a', 1));
		expect(await store.puzzles.get('a' as PuzzleId)).toEqual(record('a', 1));
		const db = await openDB('caissa');
		expect(db.version).toBe(6);
		expect([...db.objectStoreNames]).toContain('puzzles');
		db.close();
	});

	it('keeps one record per puzzle, newest dealt first', async () => {
		const { store } = await device();
		await store.puzzles.put(record('old', 1));
		await store.puzzles.put(record('new', 3));
		await store.puzzles.put(record('mid', 2, { result: null, done: false }));
		await store.puzzles.put(record('mid', 2, { updatedAt: 5 }));
		expect((await store.puzzles.list()).map((r) => r.puzzle.id)).toEqual(['new', 'mid', 'old']);
		expect((await store.puzzles.get('mid' as PuzzleId))?.done).toBe(true);
	});

	it('hides an erased puzzle but keeps its tombstone in the export', async () => {
		const { store } = await device();
		await store.puzzles.put(record('a', 1));
		await store.puzzles.remove('a' as PuzzleId);
		expect(await store.puzzles.get('a' as PuzzleId)).toBeUndefined();
		expect(await store.puzzles.list()).toEqual([]);
		const [tombstone] = (await snapshot(store)).puzzles;
		expect(tombstone).toEqual({ id: 'a', deleted: true, updatedAt: expect.any(Number) });
		expect(tombstone.updatedAt).toBeGreaterThan(1);
	});

	it('round-trips through an export, newest copy winning', async () => {
		const a = await device();
		await a.store.puzzles.put(record('a', 1));
		await a.store.puzzles.put(record('b', 2, { result: { win: false, at: 2 }, theme: 'fork' }));
		const b = await device();
		await b.store.puzzles.put(record('a', 1, { updatedAt: 9, result: { win: false, at: 9 } }));
		expect(await b.store.importAll(await a.store.exportAll())).toEqual({ games: 0, puzzles: 1 });
		expect(await b.store.puzzles.get('a' as PuzzleId)).toMatchObject({ updatedAt: 9 });
		expect(await b.store.puzzles.get('b' as PuzzleId)).toEqual(
			record('b', 2, { result: { win: false, at: 2 }, theme: 'fork' })
		);
	});

	it('reads an export written before puzzles', () => {
		const file = { format: 'caissa', version: 1, exportedAt: 1, games: [], settings: {} };
		expect(parseExport(JSON.stringify(file)).puzzles).toEqual([]);
	});

	it('refuses a puzzle whose moves are not moves', async () => {
		const { store, ImportError } = await device();
		const file = JSON.parse(await store.exportAll());
		const bad = record('bad', 1);
		file.puzzles = [{ ...bad, puzzle: { ...bad.puzzle, moves: ['g8h8', 'mate'] } }];
		const error = await store.importAll(JSON.stringify(file)).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ImportError);
		expect((error as InstanceType<typeof ImportError>).path).toBe('puzzles[0].puzzle.moves[1]');
	});
});

describe('clearing the device', () => {
	it('deletes everything and leaves nothing to sync, then starts afresh', async () => {
		const { store } = await device();
		await store.games.put(game({ id: 'g' }));
		await store.puzzles.put(played(puzzleAt('p', 1500), true, 2_000));
		await store.settings.put({ board: 'blue' });
		await store.rooms.put({
			room: 'r',
			key: 'k'.repeat(43),
			role: 'host',
			terms: null,
			kept: null,
			updatedAt: 1
		});
		await store.sync.account.put({ key: 'k', epoch: null, seq: 0 });
		const heard: string[][] = [];
		store.watch((keys) => heard.push([...keys]));

		await store.clear();
		expect(heard).toEqual([['game:g', 'puzzle:p', 'settings:settings']]);
		expect(await store.games.list()).toEqual([]);
		expect(await store.puzzles.list()).toEqual([]);
		expect(await store.rooms.list()).toEqual([]);
		expect(await store.sync.account.get()).toBeUndefined();
		expect(await store.sync.pending()).toEqual([]);
		expect((await store.settings.get()).board).toBe(DEFAULT_SETTINGS.board);
		expect(await snapshot(store)).toMatchObject({ games: [], puzzles: [] });
	});
});
