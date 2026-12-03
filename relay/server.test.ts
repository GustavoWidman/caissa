import { afterEach, describe, expect, it } from 'bun:test';
import { startRelay, type RelayFlags, type RunningRelay as Relay } from './harness.ts';
import { CLOSE, PROTOCOL, roomOf } from './protocol.ts';
import { clientOfAddress } from './server.ts';

const ORIGIN = 'https://caissa.test';
/** The rooms below go by a label; each label's token names its room. */
const ROOM = 'main';
const tokenOf = (label: string) => `token-of-the-${label}-room`;

let relays: Relay[] = [];
let sockets: WebSocket[] = [];

afterEach(async () => {
	for (const ws of sockets) ws.close();
	await Promise.all(relays.map((r) => r.stop()));
	relays = [];
	sockets = [];
});

async function relay(flags: Partial<RelayFlags> = {}): Promise<Relay> {
	const r = await startRelay({ origins: [ORIGIN], stats: true, ...flags });
	relays.push(r);
	return r;
}

/** Bun's WebSocket takes request headers, which the DOM's type does not list. */
type WithHeaders = new (
	url: URL,
	options?: { headers: Record<string, string>; protocols?: string[] }
) => WebSocket;

interface Client {
	readonly ws: WebSocket;
	/** Everything received, text frames parsed as JSON and binary frames as bytes. */
	readonly received: (Record<string, unknown> | Uint8Array)[];
	readonly closed: Promise<{ code: number; reason: string }>;
	next(test?: (frame: Record<string, unknown> | Uint8Array) => boolean): Promise<unknown>;
}

/**
 * Opens a socket to the room `label` names, with that room's token unless `protocols` says
 * otherwise.
 */
function connect(
	r: Relay,
	label = ROOM,
	origin: string | null = ORIGIN,
	headers: Record<string, string> = {},
	protocols: string[] = [PROTOCOL, `t.${tokenOf(label)}`]
): Promise<Client> {
	const url = new URL(`/relay/${roomOf(tokenOf(label))}`, r.url);
	url.protocol = 'ws:';
	const ws = new (WebSocket as unknown as WithHeaders)(url, {
		headers: { ...(origin ? { Origin: origin } : {}), ...headers },
		protocols
	});
	ws.binaryType = 'arraybuffer';
	sockets.push(ws);
	const received: Client['received'] = [];
	const waiters: {
		test: (f: Client['received'][number]) => boolean;
		resolve: (f: unknown) => void;
	}[] = [];
	ws.addEventListener('message', (event) => {
		const frame =
			typeof event.data === 'string'
				? (JSON.parse(event.data) as Record<string, unknown>)
				: new Uint8Array(event.data as ArrayBuffer);
		received.push(frame);
		for (const w of waiters.splice(0)) {
			if (w.test(frame)) w.resolve(frame);
			else waiters.push(w);
		}
	});
	const closed = new Promise<{ code: number; reason: string }>((resolve) =>
		ws.addEventListener('close', (e) => resolve({ code: e.code, reason: e.reason }))
	);
	const client: Client = {
		ws,
		received,
		closed,
		next(test = () => true) {
			const seen = received.find(test);
			if (seen) {
				received.splice(received.indexOf(seen), 1);
				return Promise.resolve(seen);
			}
			return new Promise((resolve) =>
				waiters.push({
					test,
					resolve: (f) => {
						received.splice(received.indexOf(f as never), 1);
						resolve(f);
					}
				})
			);
		}
	};
	return new Promise((resolve, reject) => {
		ws.addEventListener('open', () => resolve(client), { once: true });
		ws.addEventListener('error', () => reject(new Error('refused')), { once: true });
	});
}

const binary = (f: unknown) => f instanceof Uint8Array;
const controlOf = (t: string) => (f: unknown) =>
	!(f instanceof Uint8Array) && (f as { t?: string }).t === t;

describe('relay', () => {
	it('answers its health check, and tells nothing about its rooms', async () => {
		const r = await relay({ stats: false });
		await connect(r);
		const res = await fetch(new URL('/relay/health', r.url));
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ status: 'ok' });
		expect((await fetch(new URL('/relay/stats', r.url))).status).toBe(404);
	});

	it('pairs two sockets, tells each about the other, and forwards binary frames verbatim', async () => {
		const r = await relay();
		const a = await connect(r);
		expect(await a.next()).toEqual({ t: 'peers', n: 1 });
		const b = await connect(r);
		expect(await b.next()).toEqual({ t: 'peers', n: 2 });
		expect(await a.next()).toEqual({ t: 'join' });

		const frame = crypto.getRandomValues(new Uint8Array(512));
		a.ws.send(frame);
		expect(await b.next(binary)).toEqual(frame);
		b.ws.send(new Uint8Array([1, 2, 3]));
		expect(await a.next(binary)).toEqual(new Uint8Array([1, 2, 3]));
		expect(await r.stats()).toMatchObject({ rooms: 1, sockets: 2 });

		b.ws.close();
		expect(await a.next()).toEqual({ t: 'leave' });
	});

	it('keeps rooms apart and drops a room once it is empty', async () => {
		const r = await relay();
		const a = await connect(r, 'first-room');
		const b = await connect(r, 'other-room');
		await a.next();
		await b.next();
		a.ws.send(new Uint8Array([9]));
		await Bun.sleep(50);
		expect(b.received.some(binary)).toBe(false);
		expect((await r.stats()).rooms).toBe(2);
		a.ws.close();
		await a.closed;
		await Bun.sleep(20);
		expect(await r.stats()).toMatchObject({ rooms: 1, sockets: 1 });
	});

	it('turns away a third socket', async () => {
		const r = await relay();
		await connect(r);
		await connect(r);
		const c = await connect(r);
		expect((await c.closed).code).toBe(CLOSE.roomFull);
		expect((await r.stats()).sockets).toBe(2);
	});

	it('refuses an origin outside the allow-list and a request with none', async () => {
		const r = await relay();
		await expect(connect(r, ROOM, 'https://elsewhere.test')).rejects.toThrow();
		await expect(connect(r, ROOM, null)).rejects.toThrow();
		const res = await fetch(new URL(`/relay/${roomOf(tokenOf(ROOM))}`, r.url), {
			headers: {
				Origin: 'https://elsewhere.test',
				Upgrade: 'websocket',
				'Sec-WebSocket-Protocol': `${PROTOCOL}, t.${tokenOf(ROOM)}`
			}
		});
		expect(res.status).toBe(403);
	});

	it('allows any origin when the list holds *', async () => {
		const r = await relay({ origins: ['*'] });
		await connect(r, ROOM, null);
		expect((await r.stats()).sockets).toBe(1);
	});

	it('answers 404 for a path that is no room', async () => {
		const r = await relay();
		for (const path of ['/relay/short', '/relay/has space', '/other', '/relay/'])
			expect((await fetch(new URL(path, r.url))).status).toBe(404);
	});

	it('closes a socket that sends a frame over the size limit', async () => {
		const r = await relay({ maxFrameBytes: 1024 });
		const a = await connect(r);
		a.ws.send(new Uint8Array(1025));
		expect((await a.closed).code).toBe(1009);
	});

	it('drops what a socket sends past the rate limit, and keeps it and its peer', async () => {
		const r = await relay({ ratePerSecond: 5, rateBurst: 10 });
		const a = await connect(r);
		const b = await connect(r);
		for (let i = 0; i < 30; i++) a.ws.send(new Uint8Array([i]));
		await Bun.sleep(200);
		expect(a.ws.readyState).toBe(WebSocket.OPEN);
		expect(b.ws.readyState).toBe(WebSocket.OPEN);
		const got = b.received.filter(binary).length;
		expect(got).toBeGreaterThanOrEqual(10);
		expect(got).toBeLessThanOrEqual(12);
		expect((await r.stats()).dropped).toBeGreaterThanOrEqual(18);
		b.ws.send(new Uint8Array([1]));
		expect(await a.next(binary)).toEqual(new Uint8Array([1]));
	});

	it('closes a socket that floods far past the rate limit, and only that socket', async () => {
		const r = await relay({ ratePerSecond: 5, rateBurst: 10, floodMessages: 40 });
		const a = await connect(r);
		const b = await connect(r);
		for (let i = 0; i < 100; i++) a.ws.send(new Uint8Array([i]));
		expect((await a.closed).code).toBe(CLOSE.rateLimited);
		expect(b.ws.readyState).toBe(WebSocket.OPEN);
		expect(await b.next(controlOf('leave'))).toEqual({ t: 'leave' });
	});

	it('lets a client open only a few rooms, and another client open more', async () => {
		const r = await relay({ maxRoomsPerClient: 2, clientIpHeader: 'X-Real-IP' });
		const from = (ip: string) => ({ 'X-Real-IP': ip });
		const first = await connect(r, 'room-one-aaaa', ORIGIN, from('198.51.100.7'));
		await connect(r, 'room-two-aaaa', ORIGIN, from('198.51.100.7'));
		await expect(connect(r, 'room-three-aa', ORIGIN, from('198.51.100.7'))).rejects.toThrow();
		// Joining a room someone else opened costs nothing.
		await connect(r, 'room-four-aaa', ORIGIN, from('203.0.113.9'));
		await connect(r, 'room-four-aaa', ORIGIN, from('198.51.100.7'));
		first.ws.close();
		await first.closed;
		await Bun.sleep(20);
		await connect(r, 'room-five-aaa', ORIGIN, from('198.51.100.7'));
	});

	it('refuses new rooms past the room limit', async () => {
		const r = await relay({ maxRooms: 1 });
		await connect(r, 'first-room');
		await connect(r, 'first-room');
		await expect(connect(r, 'second-room')).rejects.toThrow();
	});

	it('pings, and closes a socket that never answers', async () => {
		const r = await relay({ pingMs: 40, idleSocketMs: 100 });
		const quiet = await connect(r, 'quiet-room');
		const chatty = await connect(r, 'chatty-room');
		const answer = setInterval(() => chatty.ws.send('{"t":"pong"}'), 30);
		try {
			expect(await quiet.next(controlOf('ping'))).toEqual({ t: 'ping' });
			expect((await quiet.closed).code).toBe(CLOSE.idle);
			await Bun.sleep(150);
			expect(chatty.ws.readyState).toBe(WebSocket.OPEN);
		} finally {
			clearInterval(answer);
		}
	});

	it('expires a room in which nothing was forwarded for too long', async () => {
		const r = await relay({ pingMs: 30, idleRoomMs: 120 });
		const a = await connect(r);
		const answer = setInterval(() => a.ws.send('{"t":"pong"}'), 20);
		try {
			expect((await a.closed).code).toBe(CLOSE.expired);
			expect((await r.stats()).rooms).toBe(0);
		} finally {
			clearInterval(answer);
		}
	});

	it('never forwards text frames', async () => {
		const r = await relay();
		const a = await connect(r);
		const b = await connect(r);
		await b.next(controlOf('peers'));
		a.ws.send('{"t":"pong"}');
		a.ws.send(new Uint8Array([7]));
		expect(await b.next(binary)).toEqual(new Uint8Array([7]));
		expect(b.received).toEqual([]);
	});

	it('gives the place of a socket that has gone silent to a newcomer, as after a network switch', async () => {
		const r = await relay({ pingMs: 30, idleSocketMs: 60_000, staleSocketMs: 100 });
		const old = await connect(r);
		const peer = await connect(r);
		const answer = setInterval(() => peer.ws.send('{"t":"pong"}'), 20);
		try {
			await Bun.sleep(150);
			// The old socket never answers, as a phone that left its network would not.
			const fresh = await connect(r);
			expect(await fresh.next(controlOf('peers'))).toEqual({ t: 'peers', n: 2 });
			expect((await old.closed).code).toBe(CLOSE.idle);
			await peer.next(controlOf('leave'));
			await peer.next(controlOf('join'));
			fresh.ws.send(new Uint8Array([4, 2]));
			expect(await peer.next(binary)).toEqual(new Uint8Array([4, 2]));
			expect(await r.stats()).toMatchObject({ rooms: 1, sockets: 2 });
		} finally {
			clearInterval(answer);
		}
	});

	it('admits a socket to the room its token names, and echoes the relay’s subprotocol', async () => {
		const r = await relay();
		const a = await connect(r);
		expect(a.ws.protocol).toBe(PROTOCOL);
		expect(roomOf(tokenOf(ROOM))).toMatch(/^[A-Za-z0-9_-]{22}$/);
	});

	it('refuses a socket without the room’s admission token', async () => {
		const r = await relay();
		const without = (protocols: string[]) => connect(r, ROOM, ORIGIN, {}, protocols);
		await expect(without([PROTOCOL])).rejects.toThrow();
		await expect(without([`t.${tokenOf(ROOM)}`])).rejects.toThrow();
		await expect(without([PROTOCOL, 't.short'])).rejects.toThrow();
		const a = await connect(r);
		await expect(without([PROTOCOL, `t.${tokenOf('another')}`])).rejects.toThrow();
		const b = await connect(r);
		expect(await b.next(controlOf('peers'))).toEqual({ t: 'peers', n: 2 });
		await a.next(controlOf('peers'));
		expect(await r.stats()).toMatchObject({ rooms: 1, sockets: 2 });
	});

	it('never gives the place of a silent socket to a newcomer without the room’s token', async () => {
		const r = await relay({ pingMs: 30, idleSocketMs: 60_000, staleSocketMs: 100 });
		const old = await connect(r);
		const peer = await connect(r);
		const answer = setInterval(() => peer.ws.send('{"t":"pong"}'), 20);
		try {
			await Bun.sleep(150);
			// Someone who knows the room's name, but not the key the token comes from.
			const guessed = [PROTOCOL, 't.guessed-token-for-room'];
			await expect(connect(r, ROOM, ORIGIN, {}, guessed)).rejects.toThrow();
			expect(old.ws.readyState).toBe(WebSocket.OPEN);
			expect(await r.stats()).toMatchObject({ rooms: 1, sockets: 2 });
			const fresh = await connect(r);
			expect(await fresh.next(controlOf('peers'))).toEqual({ t: 'peers', n: 2 });
			expect((await old.closed).code).toBe(CLOSE.idle);
		} finally {
			clearInterval(answer);
		}
	});

	it('waits two pings before it counts a socket as gone silent', async () => {
		const r = await relay({ pingMs: 100, staleSocketMs: 10 });
		await connect(r);
		await connect(r);
		await Bun.sleep(120);
		const c = await connect(r);
		expect((await c.closed).code).toBe(CLOSE.roomFull);
	});

	it('keeps a live pair against a third socket', async () => {
		const r = await relay({ pingMs: 30, staleSocketMs: 1_000 });
		await connect(r);
		await connect(r);
		await Bun.sleep(100);
		const c = await connect(r);
		expect((await c.closed).code).toBe(CLOSE.roomFull);
	});

	it('expires a room with one socket, whatever that socket sends', async () => {
		const r = await relay({ pingMs: 30, loneRoomMs: 150, ratePerSecond: 1_000, rateBurst: 1_000 });
		const a = await connect(r);
		const chatter = setInterval(() => {
			a.ws.send('{"t":"pong"}');
			a.ws.send(new Uint8Array([1]));
		}, 20);
		try {
			expect((await a.closed).code).toBe(CLOSE.expired);
		} finally {
			clearInterval(chatter);
		}
	});

	it('counts as activity only the frames it forwards', async () => {
		const r = await relay({
			pingMs: 30,
			idleRoomMs: 150,
			loneRoomMs: 60_000,
			ratePerSecond: 1_000,
			rateBurst: 1_000
		});
		const a = await connect(r);
		const b = await connect(r);
		await b.next(controlOf('peers'));
		b.ws.close();
		await a.next(controlOf('leave'));
		const chatter = setInterval(() => {
			a.ws.send('{"t":"pong"}');
			a.ws.send(new Uint8Array([1]));
		}, 20);
		try {
			expect((await a.closed).code).toBe(CLOSE.expired);
		} finally {
			clearInterval(chatter);
		}
	});

	it('caps the sockets one client holds, by the address its proxy reports', async () => {
		const r = await relay({ maxSocketsPerClient: 2, clientIpHeader: 'X-Real-IP' });
		const from = (ip: string) => ({ 'X-Real-IP': ip });
		await connect(r, 'room-one-aaaa', ORIGIN, from('198.51.100.7'));
		const second = await connect(r, 'room-two-aaaa', ORIGIN, from('198.51.100.7'));
		await expect(connect(r, 'room-three-aa', ORIGIN, from('198.51.100.7'))).rejects.toThrow();
		await connect(r, 'room-four-aaa', ORIGIN, from('203.0.113.9'));
		second.ws.close();
		await second.closed;
		await Bun.sleep(20);
		await connect(r, 'room-five-aaa', ORIGIN, from('198.51.100.7'));
	});

	it('counts a client’s place from its request, so upgrades at once cannot all pass the cap', async () => {
		const r = await relay({ maxSocketsPerClient: 2, clientIpHeader: 'X-Real-IP' });
		const from = { 'X-Real-IP': '198.51.100.7' };
		const rooms = ['room-one-aaaa', 'room-two-aaaa', 'room-three-aa', 'room-four-aaa'];
		const tries = await Promise.allSettled(rooms.map((room) => connect(r, room, ORIGIN, from)));
		expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(2);
		expect((await r.stats()).sockets).toBe(2);
	});

	it('gives a turned-away socket’s place in its client’s count back', async () => {
		const r = await relay({ maxSocketsPerClient: 3, clientIpHeader: 'X-Real-IP' });
		const from = { 'X-Real-IP': '198.51.100.7' };
		await connect(r, ROOM, ORIGIN, from);
		await connect(r, ROOM, ORIGIN, from);
		for (let i = 0; i < 3; i++) {
			const extra = await connect(r, ROOM, ORIGIN, from);
			expect((await extra.closed).code).toBe(CLOSE.roomFull);
		}
		await Bun.sleep(20);
		await connect(r, 'room-two-aaaa', ORIGIN, from);
	});

	it('counts every address in one IPv6 /56 as one client', async () => {
		const r = await relay({ maxSocketsPerClient: 2, clientIpHeader: 'X-Real-IP' });
		const from = (ip: string) => ({ 'X-Real-IP': ip });
		await connect(r, 'room-one-aaaa', ORIGIN, from('2001:db8:1:200::1'));
		await connect(r, 'room-two-aaaa', ORIGIN, from('2001:db8:1:2ff:aaaa:bbbb:cccc:dddd'));
		await expect(connect(r, 'room-three-aa', ORIGIN, from('2001:db8:1:242::1'))).rejects.toThrow();
		await connect(r, 'room-four-aaa', ORIGIN, from('2001:db8:1:300::1'));
	});

	it('names a client by its IPv4 address or its IPv6 /56', () => {
		expect(clientOfAddress('198.51.100.7')).toBe('198.51.100.7');
		expect(clientOfAddress('2001:DB8:1:2:3:4:5:6')).toBe('2001:db8:1:0::/56');
		expect(clientOfAddress('2001:db8:1:2ab:3:4:5:6')).toBe('2001:db8:1:200::/56');
		expect(clientOfAddress('2001:db8::1')).toBe('2001:db8:0:0::/56');
		expect(clientOfAddress('2001:0db8:0001:ff02::')).toBe('2001:db8:1:ff00::/56');
		expect(clientOfAddress('fe80::1%eth0')).toBe('fe80:0:0:0::/56');
		expect(clientOfAddress('::ffff:198.51.100.7')).toBe('198.51.100.7');
		expect(clientOfAddress('64:ff9b::198.51.100.7')).toBe('64:ff9b:0:0::/56');
		expect(clientOfAddress('unknown')).toBe('unknown');
		expect(clientOfAddress('1::2::3')).toBe('1::2::3');
	});

	it('drops frames for a socket that stops reading, rather than queue them or close it', async () => {
		const r = await relay({
			ratePerSecond: 100_000,
			rateBurst: 100_000,
			backpressureBytes: 64 * 1024
		});
		const { connect: tcp } = await import('node:net');
		const slow = tcp(r.port, '127.0.0.1');
		await new Promise((resolve) => slow.once('connect', resolve));
		slow.write(
			`GET /relay/${roomOf(tokenOf(ROOM))} HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: ${ORIGIN}\r\n` +
				`Sec-WebSocket-Protocol: ${PROTOCOL}, t.${tokenOf(ROOM)}\r\n` +
				'Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n' +
				'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n'
		);
		await new Promise((resolve) => slow.once('data', resolve));
		slow.pause();
		const fast = await connect(r);
		const frame = new Uint8Array(8 * 1024);
		const deadline = Date.now() + 10_000;
		for (let i = 0; Date.now() < deadline; i++) {
			fast.ws.send(frame);
			if (i % 50 === 49 && (await r.stats()).dropped > 0) break;
		}
		await Bun.sleep(50);
		expect(await r.stats()).toMatchObject({ sockets: 2 });
		expect((await r.stats()).dropped).toBeGreaterThan(0);
		expect(fast.ws.readyState).toBe(WebSocket.OPEN);
		slow.destroy();
	}, 15_000);
});
