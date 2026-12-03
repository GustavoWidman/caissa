// Measures relays: the time a 1 KB frame takes from one socket to the other in its room, over
// 100,000 frames sent one after another, and each relay process's resident memory with 200 rooms
// of two sockets open. Prints one JSON line per relay.
//
// Each argument is a command that runs a relay, split on whitespace like `CAISSA_RELAY_CMD`;
// with none, the relay is the harness's command. Given several, the run sends its frames through
// each relay in turn, so every relay meets the same load on the machine at the same moments and
// one run compares them.
// Usage: bun relay/bench.ts ['bun relay/main.ts' 'server/target/release/caissa serve' ...]
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { RELAY_CMD, relayArgs } from './harness.ts';
import { PROTOCOL, roomOf } from './protocol.ts';

const FRAMES = 100_000;
// About half a second of frames before the timing starts, which brings the cores up to speed: a
// run cut shorter lands on fast or slow cores by chance, and its times split in two.
const WARMUP = 20_000;
const ROOMS = 200;

// Every frame here is wanted, and every socket comes from one address.
const flags = {
	origins: ['*'],
	ratePerSecond: 1_000_000,
	rateBurst: 1_000_000,
	maxSocketsPerClient: 10_000,
	maxRoomsPerClient: 10_000
};

const freePort = () =>
	new Promise<number>((resolve) => {
		const server = createServer().listen(0, '127.0.0.1', () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});

interface Relay {
	readonly command: readonly string[];
	readonly port: number;
	readonly process: ChildProcess;
}

async function start(command: readonly string[]): Promise<Relay> {
	const port = await freePort();
	const [program, ...prefix] = command;
	const child = spawn(program!, [...prefix, ...relayArgs(port, flags)], {
		cwd: new URL('..', import.meta.url).pathname,
		stdio: ['ignore', 'ignore', 'inherit']
	});
	for (const deadline = Date.now() + 10_000; ;) {
		const ok = await fetch(`http://127.0.0.1:${port}/relay/health`).then(
			(res) => res.ok,
			() => false
		);
		if (ok) return { command, port, process: child };
		if (Date.now() > deadline)
			throw new Error(`${command.join(' ')} never answered its health check`);
		await Bun.sleep(20);
	}
}

/** Opens a socket to a room and resolves once the relay has told it who is there. */
function open(relay: Relay, label: string): Promise<WebSocket> {
	const token = `bench-room-token-${label}`;
	const ws = new WebSocket(`ws://127.0.0.1:${relay.port}/relay/${roomOf(token)}`, [
		PROTOCOL,
		`t.${token}`
	]);
	ws.binaryType = 'arraybuffer';
	return new Promise((resolve, reject) => {
		ws.addEventListener('message', () => resolve(ws), { once: true });
		ws.addEventListener('error', () => reject(new Error(`refused in ${label}`)), { once: true });
	});
}

/** Resident memory of a relay's process, in kilobytes. */
const rssKb = (relay: Relay) =>
	Number(execFileSync('ps', ['-o', 'rss=', '-p', String(relay.process.pid)]).toString());

const quantile = (sorted: number[], q: number) => sorted[Math.floor(q * (sorted.length - 1))]!;

const frame = new Uint8Array(1024);

/** Sends one frame from `a` and resolves with the milliseconds until it reaches `b`. */
function roundTrip(a: WebSocket, b: WebSocket): Promise<number> {
	return new Promise((resolve, reject) => {
		const on = (e: MessageEvent) => {
			if (typeof e.data === 'string') return;
			b.removeEventListener('message', on);
			const size = (e.data as ArrayBuffer).byteLength;
			if (size === frame.length) resolve(performance.now() - sent);
			else reject(new Error(`a frame of ${size} bytes arrived`));
		};
		b.addEventListener('message', on);
		const sent = performance.now();
		a.send(frame);
	});
}

const commands =
	process.argv.length > 2 ? process.argv.slice(2).map((c) => c.trim().split(/\s+/)) : [RELAY_CMD];
const relays: Relay[] = [];
try {
	for (const command of commands) relays.push(await start(command));
	const idleKb = relays.map(rssKb);

	const pairs = await Promise.all(
		relays.map(
			async (relay) => [await open(relay, 'latency'), await open(relay, 'latency')] as const
		)
	);
	const times: number[][] = relays.map(() => []);
	const elapsed = relays.map(() => 0);
	for (let i = 0; i < WARMUP + FRAMES; i++) {
		// Each relay goes first in turn, so none always follows another.
		for (let k = 0; k < relays.length; k++) {
			const r = (i + k) % relays.length;
			const ms = await roundTrip(...pairs[r]!);
			if (i < WARMUP) continue;
			times[r]!.push(ms);
			elapsed[r]! += ms;
		}
	}
	for (const [a, b] of pairs) {
		a.close();
		b.close();
	}

	for (const [r, relay] of relays.entries()) {
		const sockets: WebSocket[] = [];
		for (let i = 0; i < ROOMS; i++)
			sockets.push(await open(relay, `r${i}`), await open(relay, `r${i}`));
		await Bun.sleep(500);
		const roomsKb = rssKb(relay);
		for (const ws of sockets) ws.close();

		const sorted = times[r]!.sort((x, y) => x - y);
		console.log(
			JSON.stringify({
				relay: relay.command.join(' '),
				p50Ms: +quantile(sorted, 0.5).toFixed(4),
				p99Ms: +quantile(sorted, 0.99).toFixed(4),
				meanMs: +(elapsed[r]! / FRAMES).toFixed(4),
				idleRssMb: +(idleKb[r]! / 1024).toFixed(1),
				rooms: ROOMS,
				roomsRssMb: +(roomsKb / 1024).toFixed(1)
			})
		);
	}
} finally {
	for (const relay of relays) relay.process.kill('SIGTERM');
}
