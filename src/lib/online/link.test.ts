import { afterEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '#lib/random.ts';
import { createCipher, newInvite, type Invite, type Role } from './crypto.ts';
import { Link, newInstance, type LinkState } from './link.ts';
import { MemoryDirect, MemoryRelay, type Faults } from './testing.ts';

const links: Link[] = [];

afterEach(() => {
	for (const link of links.splice(0)) link.close();
});

async function until(test: () => boolean, ms = 5000): Promise<void> {
	const end = Date.now() + ms;
	while (!test()) {
		if (Date.now() > end) throw new Error('timed out');
		await new Promise((r) => setTimeout(r, 5));
	}
}

interface Side {
	link: Link;
	got: unknown[];
	states: LinkState[];
	sessions: { restarted: boolean }[];
}

async function side(
	invite: Invite,
	role: Role,
	relay: MemoryRelay,
	direct?: MemoryDirect,
	instance?: string,
	pace: { ratePerSecond?: number; burst?: number; retransmitMs?: number } = {}
): Promise<Side> {
	const link = new Link({
		cipher: await createCipher({ invite, role }),
		relay: relay.end(role),
		direct: direct?.connector(role),
		instance,
		ratePerSecond: 100_000,
		burst: 1000,
		retransmitMs: 40,
		...pace
	});
	links.push(link);
	const s: Side = { link, got: [], states: [], sessions: [] };
	link.on('message', (m) => void s.got.push(m));
	link.on('state', (state) => void s.states.push(state));
	link.on('session', (info) => void s.sessions.push(info));
	return s;
}

async function setup({ seed = 1, direct = false, retransmitMs = 40 } = {}) {
	const invite = newInvite();
	const random = mulberry32(seed);
	const relay = new MemoryRelay(random);
	const dc = direct ? new MemoryDirect(random) : undefined;
	const host = await side(invite, 'host', relay, dc, undefined, { retransmitMs });
	const guest = await side(invite, 'guest', relay, dc, undefined, { retransmitMs });
	relay.connect();
	return { invite, relay, direct: dc, host, guest };
}

/** Counts the frames one side puts on the relay from now on. */
function countFrames(relay: MemoryRelay, role: Role): () => number {
	const end = relay.end(role);
	const send = end.send.bind(end);
	let count = 0;
	end.send = (frame) => {
		if (end.isOpen) count++;
		send(frame);
	};
	return () => count;
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

/** Sends `count` numbered messages from each side, `pause` between bursts of ten. */
async function exchange(
	host: Side,
	guest: Side,
	count: number,
	during?: (i: number) => void | Promise<void>
) {
	for (let i = 0; i < count; i++) {
		host.link.send({ from: 'host', i });
		guest.link.send({ from: 'guest', i });
		if (i % 10 === 9) {
			await during?.(i);
			await new Promise((r) => setTimeout(r, 2));
		}
	}
	await until(() => host.got.length >= count && guest.got.length >= count, 15_000);
	await new Promise((r) => setTimeout(r, 100));
	expect(guest.got).toEqual(range(0, count).map((i) => ({ from: 'host', i })));
	expect(host.got).toEqual(range(0, count).map((i) => ({ from: 'guest', i })));
	await until(() => host.link.pending === 0 && guest.link.pending === 0);
}

const lossy = (faults: Partial<Faults>): Faults => ({
	drop: 0,
	duplicate: 0,
	jitterMs: 0,
	...faults
});

describe('link', () => {
	it('relays messages both ways in order and says so', async () => {
		const { host, guest } = await setup();
		await exchange(host, guest, 20);
		expect(host.link.state).toBe('relayed');
		expect(host.states).toEqual(['relayed']);
		expect(host.link.peerPresent).toBe(true);
		expect(host.sessions).toEqual([{ restarted: false }]);
		expect(guest.sessions).toEqual([{ restarted: false }]);
	});

	it('holds messages for a peer who has not arrived yet', async () => {
		const invite = newInvite();
		const relay = new MemoryRelay();
		const host = await side(invite, 'host', relay);
		relay.reconnect('host');
		host.link.send('early');
		host.link.send('bird');
		await new Promise((r) => setTimeout(r, 100));
		const guest = await side(invite, 'guest', relay);
		relay.reconnect('guest');
		await until(() => guest.got.length === 2);
		expect(guest.got).toEqual(['early', 'bird']);
	});

	it('moves to a direct path when one opens', async () => {
		const { host, guest } = await setup({ direct: true });
		await until(() => host.link.state === 'direct' && guest.link.state === 'direct');
		await exchange(host, guest, 30);
		expect(host.states).toEqual(['relayed', 'direct']);
	});
});

describe('link under faults', () => {
	it('delivers everything exactly once, in order, when the wire drops frames', async () => {
		const { relay, host, guest } = await setup({ seed: 2 });
		relay.faults = lossy({ drop: 0.3 });
		await exchange(host, guest, 150);
	});

	it('delivers each message once when the wire duplicates frames', async () => {
		const { relay, host, guest } = await setup({ seed: 3 });
		relay.faults = lossy({ duplicate: 0.5, jitterMs: 5 });
		await exchange(host, guest, 150);
	});

	it('puts reordered frames back in order', async () => {
		const { relay, host, guest } = await setup({ seed: 4 });
		relay.faults = lossy({ jitterMs: 30 });
		await exchange(host, guest, 150);
	});

	it('resumes after a disconnect without losing what was sent meanwhile', async () => {
		const { relay, host, guest } = await setup({ seed: 5 });
		await exchange(host, guest, 10);
		relay.disconnect('host');
		await until(() => host.link.state === 'reconnecting');
		expect(guest.link.peerPresent).toBe(false);
		for (let i = 0; i < 5; i++) host.link.send(`offline ${i}`);
		for (let i = 0; i < 5; i++) guest.link.send(`waiting ${i}`);
		await new Promise((r) => setTimeout(r, 100));
		expect(guest.got).toHaveLength(10);
		relay.reconnect('host');
		await until(() => guest.got.length === 15 && host.got.length === 15);
		expect(guest.got.slice(10)).toEqual(range(0, 5).map((i) => `offline ${i}`));
		expect(host.got.slice(10)).toEqual(range(0, 5).map((i) => `waiting ${i}`));
		expect(host.states).toEqual(['relayed', 'reconnecting', 'relayed']);
		expect(host.sessions).toHaveLength(1);
	});

	it('falls back from the direct path to the relay mid-stream and back again', async () => {
		const { direct, host, guest } = await setup({ seed: 6, direct: true });
		await until(() => host.link.state === 'direct');
		direct!.faults = lossy({ jitterMs: 10 });
		await exchange(host, guest, 200, async (i) => {
			if (i === 49) direct!.cut();
			if (i === 59) await until(() => host.link.state === 'direct');
			if (i === 99) direct!.refuse = true;
			if (i === 109) direct!.cut();
		});
		expect(host.states).toEqual(['relayed', 'direct', 'relayed', 'direct', 'relayed']);
		expect(host.link.state).toBe('relayed');
	});

	it('survives drops, duplicates, reordering, disconnects and path switches at once', async () => {
		const { relay, direct, host, guest } = await setup({ seed: 7, direct: true });
		const chaos = lossy({ drop: 0.2, duplicate: 0.2, jitterMs: 15 });
		relay.faults = chaos;
		direct!.faults = chaos;
		const random = mulberry32(99);
		await exchange(host, guest, 300, async () => {
			const roll = random();
			if (roll < 0.2) direct!.cut();
			else if (roll < 0.35) {
				const role = random() < 0.5 ? 'host' : 'guest';
				relay.disconnect(role);
				await new Promise((r) => setTimeout(r, 20));
				relay.reconnect(role);
			}
		});
	});

	it('paces its frames under a rate however much it is asked to send at once', async () => {
		const invite = newInvite();
		const relay = new MemoryRelay(mulberry32(12));
		const pace = { ratePerSecond: 40, burst: 8 };
		const host = await side(invite, 'host', relay, undefined, undefined, pace);
		const guest = await side(invite, 'guest', relay, undefined, undefined, pace);
		relay.connect();
		await until(() => host.sessions.length === 1 && guest.sessions.length === 1);
		await new Promise((r) => setTimeout(r, 300));
		const sent = countFrames(relay, 'host');
		const start = Date.now();
		for (let i = 0; i < 40; i++) host.link.send(i);
		await new Promise((r) => setTimeout(r, 250));
		const allowed = pace.burst + ((Date.now() - start) / 1000) * pace.ratePerSecond;
		expect(sent()).toBeLessThanOrEqual(Math.ceil(allowed) + 1);
		await until(() => guest.got.length === 40, 5000);
		expect(guest.got).toEqual(range(0, 40));
	});

	it('sends what waited once, not once per event, when the relay comes back', async () => {
		// No timer resends within the test, however slowly the acknowledgements come back.
		const { relay, host, guest } = await setup({ seed: 13, retransmitMs: 60_000 });
		await exchange(host, guest, 3);
		relay.disconnect('host');
		await until(() => host.link.state === 'reconnecting');
		for (let i = 0; i < 10; i++) host.link.send(`offline ${i}`);
		const sent = countFrames(relay, 'host');
		relay.reconnect('host');
		await until(() => guest.got.length === 13 && host.link.pending === 0);
		await new Promise((r) => setTimeout(r, 100));
		// Ten messages, a hello and an acknowledgement or two; never the ten twice.
		expect(sent()).toBeLessThan(16);
	});

	it('answers the hellos of a peer that lost its greeting after the relay came back', async () => {
		const { relay, host, guest } = await setup({ seed: 14 });
		await exchange(host, guest, 3);
		// Whatever the host says to the guest is lost until the host has heard the guest again.
		const end = relay.end('guest');
		const handlers = end.handlers!;
		end.listen({ ...handlers, frame: () => undefined });
		relay.disconnect('guest');
		relay.reconnect('guest');
		await new Promise((r) => setTimeout(r, 100));
		end.listen(handlers);
		guest.link.send('after');
		await until(() => host.got.length === 4, 2000);
		expect(host.got.at(-1)).toBe('after');
	});

	it('tells both sides when a peer comes back as a new run, and delivers what it missed', async () => {
		const { invite, relay, host, guest } = await setup({ seed: 8 });
		await exchange(host, guest, 5);
		guest.link.close();
		const end = relay.replace('guest');
		host.link.send('while you were away');
		const fresh = await side(invite, 'guest', relay);
		expect(fresh.link).toBeDefined();
		relay.reconnect('guest');
		await until(() => fresh.got.length === 1);
		expect(fresh.got).toEqual(['while you were away']);
		await until(() => host.sessions.length === 2);
		expect(host.sessions).toEqual([{ restarted: false }, { restarted: true }]);
		// Whether the fresh run hears of its predecessor depends on whose hello lands first.
		expect(fresh.sessions).toHaveLength(1);
		fresh.link.send('back');
		await until(() => host.got.length === 6);
		expect(host.got.at(-1)).toBe('back');
		expect(end).toBe(relay.guest);
	});

	it('opens a direct path again with a peer that reloaded', async () => {
		const { invite, relay, direct, host, guest } = await setup({ seed: 9, direct: true });
		await until(() => host.link.state === 'direct' && guest.link.state === 'direct');
		guest.link.close();
		relay.replace('guest');
		const fresh = await side(invite, 'guest', relay, direct);
		relay.reconnect('guest');
		await until(() => host.link.state === 'direct' && fresh.link.state === 'direct', 2000);
		fresh.link.send('direct again');
		await until(() => host.got.length === 1);
		expect(host.got).toEqual(['direct again']);
	});

	it('takes a reloaded peer whatever order the two runs’ ids fall in', async () => {
		const invite = newInvite();
		const relay = new MemoryRelay(mulberry32(11));
		const host = await side(invite, 'host', relay);
		const guest = await side(invite, 'guest', relay, undefined, 'zzzzzzzz');
		relay.connect();
		await exchange(host, guest, 3);
		guest.link.close();
		relay.replace('guest');
		const fresh = await side(invite, 'guest', relay, undefined, 'AAAAAAAA');
		relay.reconnect('guest');
		fresh.link.send('back');
		host.link.send('welcome');
		await until(() => host.got.length === 4 && fresh.got.length === 1);
		expect(host.got.at(-1)).toBe('back');
		expect(fresh.got).toEqual(['welcome']);
	});

	it('delivers nothing from frames recorded before this run began', async () => {
		const { invite, relay, host, guest } = await setup({ seed: 10 });
		await exchange(host, guest, 3);
		const recorded: Uint8Array[] = [];
		const handlers = relay.host.handlers!;
		relay.host.listen({
			...handlers,
			frame: (frame) => {
				recorded.push(frame.slice());
				handlers.frame(frame);
			}
		});
		guest.link.send('resign');
		await until(() => host.got.length === 4 && guest.link.pending === 0);
		// The guest leaves, the host reloads, and someone plays the recording to the new run.
		guest.link.close();
		host.link.close();
		relay.replace('host');
		const fresh = await side(invite, 'host', relay);
		relay.reconnect('host');
		for (const frame of recorded) relay.host.handlers!.frame(frame);
		await new Promise((r) => setTimeout(r, 100));
		expect(recorded.length).toBeGreaterThan(0);
		expect(fresh.got).toEqual([]);
		expect(fresh.sessions).toEqual([]);
	});

	it('ignores frames from a run of the peer that has been replaced', async () => {
		const { invite, relay, host } = await setup({ seed: 9 });
		await until(() => host.sessions.length === 1);
		const old = await createCipher({ invite, role: 'guest' });
		const late = await old.seal(
			new TextEncoder().encode(
				JSON.stringify({ t: 'd', i: newInstance(), o: null, b: 1, a: 0, s: 1, m: 'stale' })
			)
		);
		relay.host.handlers?.frame(late);
		await new Promise((r) => setTimeout(r, 50));
		expect(host.got).toEqual([]);
	});
});
