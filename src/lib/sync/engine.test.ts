import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import type { Uci } from '#lib/chess/types.ts';
import { played, puzzleAt } from '#lib/puzzles/fixtures.ts';
import { DEFAULT_ASSISTS, DEFAULT_SETTINGS } from '#lib/store/defaults.ts';
import { game } from '#lib/store/fixtures.ts';
import type { GameId, Store } from '#lib/store/index.ts';
import { recordKey } from '#lib/store/records.ts';
import { SyncError } from './client.ts';
import { join, keep, link, sync } from './engine.ts';
import { FakeServer, type Fate } from './fake-server.ts';
import { deriveKeys, nameOf, newSyncKey } from './keys.ts';
import { SCHEMA } from './seal.ts';

const ORIGIN = 'https://caissa.test';
const OPENING = ['e2e4', 'e7e5', 'g1f3', 'b8c6'] as Uci[];

interface Device {
	readonly store: Store;
	/** Turns sync on with the account's key, creating the account when the server lacks it. */
	link(key: string): Promise<void>;
	/** Turns sync on with the key of an account the server holds. */
	join(key: string): Promise<void>;
	sync(): Promise<unknown>;
	/** The same device running another build, which reads records up to `schema`. */
	update(schema: number): Device;
}

/** A BroadcastChannel that carries nothing: one device never hears another's writes. */
class Quiet {
	onmessage: unknown = null;
	postMessage() {}
	close() {}
}

/** A device with its own database, as a phone or a laptop of the player. */
async function device(server: FakeServer, schema = SCHEMA): Promise<Device> {
	globalThis.indexedDB = new IDBFactory();
	vi.stubGlobal('BroadcastChannel', Quiet);
	vi.resetModules();
	const { openStore } = await import('#lib/store/index.ts');
	return over(await openStore(), server, schema);
}

function over(store: Store, server: FakeServer, schema: number): Device {
	const options = { store, origin: ORIGIN, fetch: server.fetch, schema };
	return {
		store,
		link: (key) => link(options, key),
		join: (key) => join(options, key),
		sync: () => sync(options),
		update: (next) => over(store, server, next)
	};
}

/** Two devices linked to one account. */
async function pair(server = new FakeServer()) {
	const key = newSyncKey();
	const phone = await device(server);
	const laptop = await device(server);
	await phone.link(key);
	await laptop.link(key);
	return { server, key, phone, laptop };
}

/** Syncs each device in turn, twice over, so that each sees what the others pushed. */
async function settle(...devices: Device[]) {
	for (let i = 0; i < 2; i++) for (const d of devices) await d.sync();
}

/** What a device holds: its games with their moves and result, its puzzles, and two settings. */
async function holdings(store: Store) {
	const games = await store.games.list();
	const puzzles = await store.puzzles.list();
	const settings = await store.settings.get();
	return {
		games: games
			.map((g) => `${g.id}: ${g.moves.join(' ')}${g.result ? ` ${g.result.termination}` : ''}`)
			.sort(),
		puzzles: puzzles.map((p) => p.puzzle.id).sort(),
		settings: { theme: settings.theme, board: settings.board }
	};
}

const pending = async (store: Store) => (await store.sync.pending()).map((s) => s.key);

async function serverName(key: string, id: string) {
	return nameOf(await deriveKeys(key), recordKey({ kind: 'game', id: id as GameId }));
}

const played1 = (id: string, moves = OPENING, at = 1_000) =>
	game({ id, moves, result: null, createdAt: at, updatedAt: at });

const LINE = (id: string, extra = '') => `${id}: e2e4 e7e5 g1f3 b8c6${extra}`;

describe('two devices of one account', () => {
	it('end with each other’s games, puzzles and settings', async () => {
		const { phone, laptop } = await pair();
		await phone.store.games.put(played1('g1'));
		await phone.store.puzzles.put(played(puzzleAt('p1', 1500), true, 2_000));
		await laptop.store.games.put(played1('g2'));
		await laptop.store.settings.put({ board: 'walnut' });

		await settle(phone, laptop);

		const want = {
			games: [LINE('g1'), LINE('g2')],
			puzzles: ['p1'],
			settings: { theme: 'system', board: 'walnut' }
		};
		expect(await holdings(phone.store)).toEqual(want);
		expect(await holdings(laptop.store)).toEqual(want);
		expect(await pending(phone.store)).toEqual([]);
		expect(await pending(laptop.store)).toEqual([]);
	});
});

describe('a deletion', () => {
	it('reaches every device once the account holds the record', async () => {
		const { phone, laptop } = await pair();
		await phone.store.games.put(played1('g1'));
		await settle(phone, laptop);
		await laptop.store.games.remove('g1' as GameId);
		await settle(laptop, phone);
		expect((await holdings(phone.store)).games).toEqual([]);
	});

	it('deletes nothing on the account from a device that erased its data before it first linked', async () => {
		const server = new FakeServer();
		const key = newSyncKey();
		const phone = await device(server);
		await phone.link(key);
		await phone.store.games.put(played1('shared'));
		await phone.store.games.put(played1('g1'));
		await phone.sync();

		// The laptop took the phone's games from an export, played one of its own, and erased
		// both before it ever linked.
		const laptop = await device(server);
		await laptop.store.importAll(await phone.store.exportAll());
		await laptop.store.games.put(played1('own'));
		await laptop.store.games.remove('shared' as GameId);
		await laptop.store.games.remove('own' as GameId);
		await laptop.link(key);
		await settle(laptop, phone);

		const games = [LINE('g1'), LINE('shared')];
		expect((await holdings(phone.store)).games).toEqual(games);
		expect((await holdings(laptop.store)).games).toEqual(games);
		const { id } = await deriveKeys(key);
		expect(server.records(id).has(await serverName(key, 'own'))).toBe(false);
		expect(await pending(laptop.store)).toEqual([]);
	});
});

describe('a run cut short', () => {
	/**
	 * The laptop holds three games on the account. The phone has a game, a puzzle and a setting
	 * of its own and links. Its first run stops at call `stop.call` of the run as `stop.fate`
	 * says, and both devices then sync on. Pages hold two records, so a pull takes several.
	 */
	async function cut(stop?: { readonly call: number; readonly fate: Fate }) {
		const server = new FakeServer({ pageRecords: 2 });
		const key = newSyncKey();
		const laptop = await device(server);
		await laptop.link(key);
		for (const id of ['l1', 'l2', 'l3']) await laptop.store.games.put(played1(id));
		await laptop.sync();

		const phone = await device(server);
		await phone.store.games.put(played1('p1'));
		await phone.store.puzzles.put(played(puzzleAt('z1', 1500), true, 2_000));
		await phone.store.settings.put({ board: 'blue' });
		await phone.link(key);
		const start = server.calls;
		server.intercept = (call) => (stop && call.n === start + stop.call ? stop.fate : undefined);
		const first = await phone.sync().then(
			() => undefined,
			(error: unknown) => error
		);
		const calls = server.calls - start;
		server.intercept = undefined;
		await settle(phone, laptop);

		const { id } = await deriveKeys(key);
		return {
			first,
			calls,
			end: {
				phone: await holdings(phone.store),
				laptop: await holdings(laptop.store),
				pending: [...(await pending(phone.store)), ...(await pending(laptop.store))],
				revs: [...server.records(id).values()].map((r) => r.rev).sort()
			}
		};
	}

	it('ends where a whole run ends, wherever it stopped', async () => {
		const whole = await cut();
		expect(whole.first).toBeUndefined();
		expect(whole.end.phone.games).toHaveLength(4);
		expect(whole.end.phone).toEqual(whole.end.laptop);

		for (let call = 1; call <= whole.calls; call++)
			for (const fate of ['drop', 'lose'] as const) {
				const { first, end } = await cut({ call, fate });
				expect(first, `call ${call}, ${fate}`).toBeInstanceOf(SyncError);
				expect(end, `call ${call}, ${fate}`).toEqual(whole.end);
			}
	});

	it('keeps an edit made during a push waiting, and pushes it', async () => {
		const { server, phone, laptop } = await pair();
		await phone.store.games.put(played1('g1', OPENING.slice(0, 2)));
		server.intercept = async (call) => {
			if (!call.path.endsWith('/push')) return undefined;
			server.intercept = undefined;
			await phone.store.games.put(played1('g1', OPENING, 2_000));
			return undefined;
		};
		await phone.sync();
		await laptop.sync();
		expect((await holdings(laptop.store)).games).toEqual([LINE('g1')]);
		expect(await pending(phone.store)).toEqual([]);
	});

	it('takes the account’s rev when the answer to a push was lost', async () => {
		const { server, key, phone, laptop } = await pair();
		await phone.store.games.put(played1('g1'));
		server.intercept = (call) => (call.path.endsWith('/push') ? 'lose' : undefined);
		await expect(phone.sync()).rejects.toMatchObject({ code: 'network' });
		server.intercept = undefined;
		await phone.sync();

		const { id } = await deriveKeys(key);
		expect(server.records(id).get(await serverName(key, 'g1'))?.rev).toBe(1);
		expect(await pending(phone.store)).toEqual([]);
		await phone.store.games.put(played1('g1', [...OPENING, 'f1c4'] as Uci[], 2_000));
		await settle(phone, laptop);
		expect((await holdings(laptop.store)).games).toEqual([LINE('g1', ' f1c4')]);
	});
});

describe('a record this device cannot read', () => {
	it('waits when a newer build wrote it, and is read once the app updates', async () => {
		const { phone, laptop } = await pair();
		await phone.store.games.put(played1('g1'));
		await phone.store.games.put(played1('g2'));
		await phone.update(SCHEMA + 1).sync();

		await laptop.sync();
		await laptop.sync();
		expect((await holdings(laptop.store)).games).toEqual([]);
		expect(await laptop.store.sync.setAside.list()).toHaveLength(2);

		await laptop.update(SCHEMA + 1).sync();
		expect((await holdings(laptop.store)).games).toEqual([LINE('g1'), LINE('g2')]);
		expect(await laptop.store.sync.setAside.list()).toEqual([]);
	});

	it('waits when it fails to decrypt, while the rest syncs, until a good version comes', async () => {
		const { server, key, phone, laptop } = await pair();
		await phone.store.games.put(played1('g1'));
		await phone.store.games.put(played1('g2'));
		await phone.sync();
		const { id } = await deriveKeys(key);
		const name = await serverName(key, 'g1');
		const row = server.records(id).get(name)!;
		const flipped = row.blob[20] === 'A' ? 'B' : 'A';
		server.serve(id, name, {
			rev: row.rev,
			blob: row.blob.slice(0, 20) + flipped + row.blob.slice(21)
		});

		await laptop.sync();
		expect((await holdings(laptop.store)).games).toEqual([LINE('g2')]);
		expect(await laptop.store.sync.setAside.list()).toHaveLength(1);

		await phone.store.games.put(played1('g1', [...OPENING, 'f1c4'] as Uci[], 2_000));
		await settle(phone, laptop);
		expect((await holdings(laptop.store)).games).toEqual([LINE('g1', ' f1c4'), LINE('g2')]);
		expect(await laptop.store.sync.setAside.list()).toEqual([]);
	});
});

it('keeps the newer version when the server serves an older rev after it', async () => {
	const { server, key, phone, laptop } = await pair();
	await phone.store.games.put(played1('g1', OPENING.slice(0, 2)));
	await settle(phone, laptop);
	const { id } = await deriveKeys(key);
	const name = await serverName(key, 'g1');
	const old = server.records(id).get(name)!;
	await phone.store.games.put(played1('g1', OPENING, 2_000));
	await settle(phone, laptop);
	expect((await holdings(laptop.store)).games).toEqual([LINE('g1')]);

	server.serve(id, name, old);
	await laptop.sync();
	expect((await holdings(laptop.store)).games).toEqual([LINE('g1')]);

	// The old blob passed off as a newer version does not open.
	server.serve(id, name, { rev: 5, blob: old.blob });
	await laptop.sync();
	expect((await holdings(laptop.store)).games).toEqual([LINE('g1')]);
	expect(await laptop.store.sync.setAside.list()).toHaveLength(1);
});

describe('an account that starts over', () => {
	it('ends with every device holding every record after the server is restored from a backup', async () => {
		const { server, phone, laptop } = await pair();
		await phone.store.games.put(played1('g1'));
		await phone.store.games.put(played1('gone'));
		await settle(phone, laptop);
		const backup = server.backup();

		await phone.store.games.put(played1('g2'));
		await laptop.store.games.put(played1('g3'));
		await laptop.store.settings.put({ theme: 'dark' });
		await phone.store.games.remove('gone' as GameId);
		await settle(phone, laptop);

		server.restore(backup);
		await settle(laptop, phone);

		const want = {
			games: [LINE('g1'), LINE('g2'), LINE('g3')],
			puzzles: [],
			settings: { theme: 'dark', board: 'green' }
		};
		expect(await holdings(phone.store)).toEqual(want);
		expect(await holdings(laptop.store)).toEqual(want);
		expect([...(await pending(phone.store)), ...(await pending(laptop.store))]).toEqual([]);
	});

	it('takes the records another device holds after one device restores the account', async () => {
		const { server, key, phone, laptop } = await pair();
		await phone.store.games.put(played1('g1'));
		await settle(phone, laptop);
		await laptop.store.games.put(played1('g2'));

		server.lose();
		await expect(phone.sync()).rejects.toMatchObject({ code: 'unauthorized' });
		await phone.link(key);
		await phone.sync();
		await settle(laptop, phone);

		expect((await holdings(phone.store)).games).toEqual([LINE('g1'), LINE('g2')]);
		expect((await holdings(laptop.store)).games).toEqual([LINE('g1'), LINE('g2')]);
	});
});

it('merges the settings field by field, and keeps each device’s own', async () => {
	const { phone, laptop } = await pair();
	const now = vi.spyOn(Date, 'now');
	await phone.store.settings.put({ theme: 'dark', pieces: 'gioco' });
	await settle(phone, laptop);

	// Offline, each changes a field of its own, and both change the pieces, the laptop later.
	now.mockReturnValue(10_000);
	await phone.store.settings.put({ theme: 'light', pieces: 'cardinal' });
	await phone.store.settings.put({ sound: { enabled: false, volume: 0.2, theme: 'synth' } });
	now.mockReturnValue(20_000);
	await laptop.store.settings.put({ board: 'blue', pieces: 'maestro' });
	now.mockRestore();

	const { settings } = await import('#lib/store/settings.svelte.ts');
	await settings.load(laptop.store);
	await settle(phone, laptop);

	for (const store of [phone.store, laptop.store]) {
		const { theme, board, pieces } = await store.settings.get();
		expect({ theme, board, pieces }).toEqual({ theme: 'light', board: 'blue', pieces: 'maestro' });
	}
	expect((await phone.store.settings.get()).sound).toEqual({
		enabled: false,
		volume: 0.2,
		theme: 'synth'
	});
	expect((await laptop.store.settings.get()).sound).toEqual(DEFAULT_SETTINGS.sound);
	// The laptop's settings in memory took the merge, so its next change starts from it.
	expect(settings.current.theme).toBe('light');
});

it('saves a game that does not merge with both versions, and syncs the rest', async () => {
	const { server, key, phone, laptop } = await pair();
	await phone.store.games.put(played1('g1'));
	await settle(phone, laptop);

	const resigned = game({
		id: 'g1',
		moves: OPENING,
		result: { winner: 'black', termination: 'resignation' },
		updatedAt: 2_000
	});
	const playedOn = played1('g1', [...OPENING, 'f1c4'] as Uci[], 3_000);
	await phone.store.games.put(resigned);
	await laptop.store.games.put(playedOn);
	await laptop.sync();
	await phone.sync();

	expect(await phone.store.sync.conflicts.list()).toEqual([
		{ id: 'g1', local: resigned, remote: playedOn, rev: 2 }
	]);
	expect(await phone.store.games.get('g1' as GameId)).toEqual(resigned);

	await phone.store.games.put(played1('g2'));
	await settle(phone, laptop);
	expect((await holdings(laptop.store)).games).toEqual([LINE('g1', ' f1c4'), LINE('g2')]);
	const { id } = await deriveKeys(key);
	expect(server.records(id).get(await serverName(key, 'g1'))?.rev).toBe(2);
});

describe('keeping one version of a conflicting game', () => {
	/** The phone resigned with two takebacks; the laptop played on with a hint and the eval bar. */
	async function split() {
		const devices = await pair();
		const { phone, laptop } = devices;
		await phone.store.games.put(played1('g1'));
		await settle(phone, laptop);
		const resigned = game({
			id: 'g1',
			moves: OPENING,
			result: { winner: 'black', termination: 'resignation' },
			takebacks: 2,
			updatedAt: 2_000
		});
		const playedOn = game({
			...played1('g1', [...OPENING, 'f1c4'] as Uci[], 3_000),
			hints: 1,
			assists: { ...DEFAULT_ASSISTS, evalBar: true }
		});
		await phone.store.games.put(resigned);
		await laptop.store.games.put(playedOn);
		await laptop.sync();
		await phone.sync();
		return { ...devices, resigned, playedOn };
	}

	const help = { takebacks: 2, hints: 1, assists: { ...DEFAULT_ASSISTS, evalBar: true } };

	it.each([
		['this device’s', 'local', ' resignation'],
		['the other', 'remote', ' f1c4']
	] as const)(
		'keeps %s with the help of both, and every device ends with it',
		async (_, side, end) => {
			const { server, key, phone, laptop, resigned, playedOn } = await split();
			const kept = side === 'local' ? resigned : playedOn;

			expect(await keep(phone.store, 'g1' as GameId, side)).toBe(true);
			expect(await phone.store.games.get('g1' as GameId)).toEqual({
				...kept,
				...help,
				updatedAt: 3_000
			});
			expect(await phone.store.sync.conflicts.list()).toEqual([]);
			// Pending on the account's version the conflict saved, so the push goes over it.
			expect(await phone.store.sync.pending()).toEqual([
				expect.objectContaining({ key: recordKey({ kind: 'game', id: 'g1' as GameId }), rev: 2 })
			]);

			await settle(phone, laptop);
			for (const store of [phone.store, laptop.store]) {
				expect((await holdings(store)).games).toEqual([LINE('g1', end)]);
				expect(await store.games.get('g1' as GameId)).toMatchObject(help);
				expect(await store.sync.conflicts.list()).toEqual([]);
				expect(await pending(store)).toEqual([]);
			}
			const { id } = await deriveKeys(key);
			expect(server.records(id).get(await serverName(key, 'g1'))?.rev).toBe(3);
		}
	);

	it('keeps this device’s game as it went on after the conflict', async () => {
		const { phone, laptop, resigned } = await split();
		const later = {
			...resigned,
			moves: [...OPENING, 'd2d4'] as Uci[],
			result: null,
			updatedAt: 4_000
		};
		await phone.store.games.put(later);
		expect((await phone.store.sync.conflicts.list())[0]?.local).toEqual(later);

		await keep(phone.store, 'g1' as GameId, 'local');
		await settle(phone, laptop);
		expect((await holdings(laptop.store)).games).toEqual([LINE('g1', ' d2d4')]);
	});

	it('does nothing to a game with no conflict', async () => {
		const { phone, laptop } = await split();
		await keep(phone.store, 'g1' as GameId, 'remote');
		await settle(phone, laptop);
		const before = await phone.store.games.get('g1' as GameId);

		expect(await keep(phone.store, 'g1' as GameId, 'local')).toBe(false);
		expect(await phone.store.games.get('g1' as GameId)).toEqual(before);
		expect(await pending(phone.store)).toEqual([]);
	});
});

describe('joining an account', () => {
	it('takes the account’s records onto a device that holds its key', async () => {
		const server = new FakeServer();
		const key = newSyncKey();
		const phone = await device(server);
		await phone.link(key);
		await phone.store.games.put(played1('g1'));
		await phone.sync();

		const laptop = await device(server);
		await laptop.join(key);
		await laptop.sync();
		expect((await holdings(laptop.store)).games).toEqual([LINE('g1')]);
	});

	it('creates no account for a key the server does not know, and leaves the device off', async () => {
		const server = new FakeServer();
		const laptop = await device(server);
		await expect(laptop.join(newSyncKey())).rejects.toMatchObject({ code: 'unauthorized' });
		expect(await laptop.store.sync.account.get()).toBeUndefined();
		expect(await laptop.sync()).toBe('off');
	});
});

it('saves when it last synced and what the account takes, the records it just pushed included', async () => {
	const server = new FakeServer();
	const key = newSyncKey();
	const phone = await device(server);
	await phone.link(key);
	await phone.store.games.put(played1('g1'));
	await phone.store.games.put(played1('g2'));
	const now = vi.spyOn(Date, 'now').mockReturnValue(5_000);
	await phone.sync();
	now.mockRestore();

	const { id } = await deriveKeys(key);
	const held = [...server.records(id).values()];
	expect(held).toHaveLength(2);
	const bytes = held.reduce((sum, row) => sum + Buffer.from(row.blob, 'base64url').length, 0);
	expect((await phone.store.sync.account.get())?.synced).toEqual({
		at: 5_000,
		bytes,
		maxBytes: 64 << 20
	});
});
