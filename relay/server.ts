import type { Server, ServerWebSocket } from 'bun';

/**
 * The relay pairs two browsers by room and forwards their binary frames to each other
 * verbatim. The frames are end-to-end encrypted by the clients, so the relay never sees a
 * move or a name. The only frames it writes itself are small JSON text frames about presence
 * and liveness:
 *
 * - `{"t":"peers","n":1|2}` on connecting: the sockets in the room, this one included;
 * - `{"t":"join"}` and `{"t":"leave"}` when the other socket comes and goes;
 * - `{"t":"ping"}` every `pingMs`, which the client answers with any text frame.
 *
 * A socket closes with one of the `CLOSE` codes when it breaks a limit. A room holds two
 * sockets, but a socket that has missed two pings gives its place to a newcomer, as when a phone
 * switches networks and its old socket has not yet timed out. A room counts as active only
 * while it forwards frames between two sockets, and a room with one socket lasts minutes.
 *
 * Each socket names an admission token in its URL, `/relay/<room>?t=<token>`, which the clients
 * derive from the key in the invite link. A room holds to the first token it sees: a socket with
 * another one is refused, so someone who learns a room's name but not its key can neither join
 * it nor take the place of a socket gone silent. The room forgets its token once it is empty.
 *
 * Each client may hold a few sockets at once, counted from the request on, so that many
 * upgrades at once cannot all pass the check. An IPv6 client is its /64, the block one home or
 * phone gets. Behind a proxy the client is whatever address the proxy writes into
 * `clientIpHeader`, which is to be trusted only because the relay listens where nothing but that
 * proxy can reach it.
 */

export const CLOSE = {
	/** The room already holds two sockets, both live. */
	roomFull: 4409,
	/** The relay holds as many rooms as it may. */
	busy: 4503,
	/** Too many messages for the rate limit. */
	rateLimited: 4429,
	/** Nothing received from the socket for `idleSocketMs`, or for `staleSocketMs` when a newcomer wants its place. */
	idle: 4408,
	/** No frame forwarded in the room for `idleRoomMs`, or no other socket for `loneRoomMs`. */
	expired: 4410,
	/** The socket's admission token is not the room's. */
	forbidden: 4403,
	/** The relay is shutting down. */
	goingAway: 1001
} as const;

export interface RelayOptions {
	readonly port: number;
	readonly hostname?: string;
	/** Origins whose pages may connect. `*` allows any, including requests with no Origin. */
	readonly allowedOrigins: readonly string[];
	/** The largest frame a client may send. Bun closes the socket with 1009 above it. */
	readonly maxFrameBytes?: number;
	readonly maxRooms?: number;
	/** Messages a socket may send per second on average, and in one burst. */
	readonly ratePerSecond?: number;
	readonly rateBurst?: number;
	readonly pingMs?: number;
	readonly idleSocketMs?: number;
	/** A socket silent this long gives its place in a full room to a newcomer; at least two pings. */
	readonly staleSocketMs?: number;
	readonly idleRoomMs?: number;
	/** How long a room lasts with one socket in it. */
	readonly loneRoomMs?: number;
	/** Bytes queued for a socket that reads too slowly before the relay closes it. */
	readonly backpressureBytes?: number;
	/** Sockets one client may hold at once. */
	readonly maxSocketsPerClient?: number;
	/** The request header a trusted proxy in front writes the client's address into. */
	readonly clientIpHeader?: string;
}

export const DEFAULTS = {
	maxFrameBytes: 8 * 1024,
	maxRooms: 2000,
	ratePerSecond: 20,
	rateBurst: 60,
	// Cloudflare cuts a WebSocket that carries nothing for 100 s.
	pingMs: 25_000,
	idleSocketMs: 70_000,
	// A live client answers every ping within a few seconds; one missed ping is no proof of a
	// dead socket, since a ping and its answer can each wait out a busy network.
	staleSocketMs: 50_000,
	idleRoomMs: 2 * 60 * 60 * 1000,
	loneRoomMs: 10 * 60 * 1000,
	backpressureBytes: 128 * 1024,
	maxSocketsPerClient: 16
} as const;

const ROOM = /^\/relay\/([A-Za-z0-9_-]{8,64})$/;
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

interface Peer {
	readonly room: string;
	readonly token: string;
	readonly client: string;
	/** Whether the socket still holds its place in its client's count. */
	counted: boolean;
	tokens: number;
	refilledAt: number;
	seenAt: number;
}

interface Room {
	readonly sockets: Set<ServerWebSocket<Peer>>;
	/** The admission token of the room's first socket, which every other must match. */
	readonly token: string;
	/** When a frame was last forwarded. */
	activeAt: number;
	/** Since when the room has held one socket, or null while it holds two. */
	aloneSince: number | null;
}

export interface Relay {
	readonly url: URL;
	readonly port: number;
	stats(): { readonly rooms: number; readonly sockets: number };
	stop(): Promise<void>;
}

const control = (frame: Record<string, unknown>) => JSON.stringify(frame);

/**
 * The client an address counts as: an IPv4 address as it is, an IPv6 address as its /64, and
 * an IPv4 address mapped into IPv6 as the IPv4 address. Anything unparsable stays as it is.
 */
export function clientOfAddress(address: string): string {
	const a = address.trim().toLowerCase().replace(/%.*$/, '');
	if (!a.includes(':')) return a;
	const halves = a.split('::');
	if (halves.length > 2) return a;
	const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(a)?.[1];
	const groups = (text: string | undefined) =>
		!text ? [] : text.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g]));
	const head = groups(halves[0]);
	const tail = groups(halves[1]);
	const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
	if (fill < 0 || head.length + fill + tail.length !== 8) return a;
	const all = [...head, ...Array<string>(fill).fill('0'), ...tail].map((g) =>
		/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16).toString(16) : null
	);
	if (all.includes(null)) return a;
	if (dotted && all.slice(0, 5).every((g) => g === '0') && all[5] === 'ffff') return dotted;
	return `${all.slice(0, 4).join(':')}::/64`;
}

export function startRelay(options: RelayOptions): Relay {
	const given = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
	const o = { ...DEFAULTS, ...(given as RelayOptions) };
	const staleSocketMs = Math.max(o.staleSocketMs, 2 * o.pingMs);
	const anyOrigin = o.allowedOrigins.includes('*');
	const origins = new Set(o.allowedOrigins);
	const rooms = new Map<string, Room>();
	const perClient = new Map<string, number>();
	let sockets = 0;

	const allowed = (origin: string | null) => anyOrigin || (origin !== null && origins.has(origin));

	const other = (room: Room, ws: ServerWebSocket<Peer>) => [...room.sockets].find((s) => s !== ws);

	/** Takes a socket out of its room; false when it was not in one. */
	function leave(room: Room, ws: ServerWebSocket<Peer>): boolean {
		if (!room.sockets.delete(ws)) return false;
		sockets--;
		if (room.sockets.size === 0) rooms.delete(ws.data.room);
		else {
			room.aloneSince = Date.now();
			for (const s of room.sockets) s.send(control({ t: 'leave' }));
		}
		return true;
	}

	function clientOf(request: Request, server: Server<Peer>): string {
		const header = o.clientIpHeader && request.headers.get(o.clientIpHeader)?.trim();
		return clientOfAddress(header || server.requestIP(request)?.address || 'unknown');
	}

	/** Gives back a socket's place in its client's count, once. */
	function uncount(peer: Peer) {
		if (!peer.counted) return;
		peer.counted = false;
		const left = (perClient.get(peer.client) ?? 1) - 1;
		if (left > 0) perClient.set(peer.client, left);
		else perClient.delete(peer.client);
	}

	/** Charges one message to the socket's bucket; false when the bucket is empty. */
	function spend(peer: Peer, now: number): boolean {
		peer.tokens = Math.min(
			o.rateBurst,
			peer.tokens + ((now - peer.refilledAt) / 1000) * o.ratePerSecond
		);
		peer.refilledAt = now;
		if (peer.tokens < 1) return false;
		peer.tokens -= 1;
		return true;
	}

	const server: Server<Peer> = Bun.serve<Peer>({
		port: o.port,
		hostname: o.hostname ?? '127.0.0.1',
		fetch(request, server) {
			const url = new URL(request.url);
			if (url.pathname === '/relay/health') return Response.json({ status: 'ok' });
			const match = ROOM.exec(url.pathname);
			if (!match || request.method !== 'GET') return new Response('not found', { status: 404 });
			if (!allowed(request.headers.get('origin')))
				return new Response('origin not allowed', { status: 403 });
			const room = match[1]!;
			const token = url.searchParams.get('t') ?? '';
			if (!TOKEN.test(token)) return new Response('no admission token', { status: 403 });
			const existing = rooms.get(room);
			if (existing && existing.token !== token)
				return new Response('wrong admission token', { status: 403 });
			if (!existing && rooms.size >= o.maxRooms)
				return new Response('too many rooms', { status: 503 });
			const client = clientOf(request, server);
			const held = perClient.get(client) ?? 0;
			if (held >= o.maxSocketsPerClient) return new Response('too many sockets', { status: 429 });
			const now = Date.now();
			const data: Peer = {
				room,
				token,
				client,
				counted: true,
				tokens: o.rateBurst,
				refilledAt: now,
				seenAt: now
			};
			// The place is taken now, before the upgrade completes.
			perClient.set(client, held + 1);
			if (server.upgrade(request, { data })) return undefined;
			uncount(data);
			return new Response('expected a websocket', { status: 426 });
		},
		websocket: {
			maxPayloadLength: o.maxFrameBytes,
			// A socket that stops reading is closed before its queue grows past this.
			backpressureLimit: o.backpressureBytes,
			closeOnBackpressureLimit: true,
			// The relay runs its own liveness check below.
			idleTimeout: 0,
			sendPings: false,
			open(ws) {
				const { room: name, token } = ws.data;
				const now = Date.now();
				let room = rooms.get(name);
				if (!room) {
					if (rooms.size >= o.maxRooms) return ws.close(CLOSE.busy, 'too many rooms');
					room = { sockets: new Set(), token, activeAt: now, aloneSince: now };
					rooms.set(name, room);
				}
				// Another socket may have opened the room between this one's request and now.
				if (room.token !== token) return ws.close(CLOSE.forbidden, 'wrong admission token');
				if (room.sockets.size >= 2)
					for (const s of room.sockets)
						if (now - s.data.seenAt > staleSocketMs && leave(room, s))
							s.close(CLOSE.idle, 'replaced');
				if (room.sockets.size >= 2) return ws.close(CLOSE.roomFull, 'room full');
				room.sockets.add(ws);
				sockets++;
				room.aloneSince = room.sockets.size === 1 ? now : null;
				ws.send(control({ t: 'peers', n: room.sockets.size }));
				other(room, ws)?.send(control({ t: 'join' }));
			},
			message(ws, message) {
				const now = Date.now();
				ws.data.seenAt = now;
				if (!spend(ws.data, now)) return ws.close(CLOSE.rateLimited, 'rate limited');
				// Text frames are the client's keepalive answers; only binary frames are forwarded.
				if (typeof message === 'string') return;
				const room = rooms.get(ws.data.room);
				if (!room?.sockets.has(ws)) return;
				const to = other(room, ws);
				if (!to) return;
				room.activeAt = now;
				to.send(message);
			},
			close(ws) {
				const room = rooms.get(ws.data.room);
				if (room) leave(room, ws);
				uncount(ws.data);
			}
		}
	});

	const sweep = setInterval(() => {
		const now = Date.now();
		for (const room of rooms.values()) {
			const expired =
				now - room.activeAt > o.idleRoomMs ||
				(room.aloneSince !== null && now - room.aloneSince > o.loneRoomMs);
			for (const ws of room.sockets) {
				if (expired) ws.close(CLOSE.expired, 'room expired');
				else if (now - ws.data.seenAt > o.idleSocketMs) ws.close(CLOSE.idle, 'idle');
				else ws.send(control({ t: 'ping' }));
			}
		}
	}, o.pingMs);

	return {
		url: server.url,
		port: server.port!,
		stats: () => ({ rooms: rooms.size, sockets }),
		async stop() {
			clearInterval(sweep);
			for (const room of rooms.values())
				for (const ws of room.sockets) ws.close(CLOSE.goingAway, 'relay stopping');
			await server.stop(true);
		}
	};
}
