// Measures a relay: the time a 1 KB frame takes from one socket to the other in its room, over
// 1,000 frames sent one after another, and the relay process's resident memory with 200 rooms
// of two sockets open. The relay is the harness's command, `CAISSA_RELAY_CMD` or the Bun relay,
// so the same run compares two relays.
// Usage: [CAISSA_RELAY_CMD=...] bun relay/bench.ts
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { RELAY_CMD, relayArgs } from './harness.ts';
import { PROTOCOL, roomOf } from './protocol.ts';

const FRAMES = 1_000;
const WARMUP = 200;
const ROOMS = 200;

const port = await new Promise<number>((resolve) => {
	const server = createServer().listen(0, '127.0.0.1', () => {
		const { port } = server.address() as { port: number };
		server.close(() => resolve(port));
	});
});

// Every frame here is wanted, and every socket comes from one address.
const flags = {
	origins: ['*'],
	ratePerSecond: 1_000_000,
	rateBurst: 1_000_000,
	maxSocketsPerClient: 10_000,
	maxRoomsPerClient: 10_000
};
const [command, ...prefix] = RELAY_CMD;
const relay = spawn(command!, [...prefix, ...relayArgs(port, flags)], {
	cwd: new URL('..', import.meta.url).pathname,
	stdio: ['ignore', 'ignore', 'inherit']
});

for (const deadline = Date.now() + 10_000; ;) {
	const ok = await fetch(`http://127.0.0.1:${port}/relay/health`).then(
		(res) => res.ok,
		() => false
	);
	if (ok) break;
	if (Date.now() > deadline) throw new Error('the relay never answered its health check');
	await Bun.sleep(20);
}

/** Opens a socket to a room and resolves once the relay has told it who is there. */
function open(label: string): Promise<WebSocket> {
	const token = `bench-room-token-${label}`;
	const ws = new WebSocket(`ws://127.0.0.1:${port}/relay/${roomOf(token)}`, [
		PROTOCOL,
		`t.${token}`
	]);
	ws.binaryType = 'arraybuffer';
	return new Promise((resolve, reject) => {
		ws.addEventListener('message', () => resolve(ws), { once: true });
		ws.addEventListener('error', () => reject(new Error(`refused in ${label}`)), { once: true });
	});
}

/** Resident memory of the relay's process, in kilobytes. */
const rssKb = () => Number(execFileSync('ps', ['-o', 'rss=', '-p', String(relay.pid)]).toString());

const quantile = (sorted: number[], q: number) => sorted[Math.floor(q * (sorted.length - 1))]!;

try {
	const idleKb = rssKb();

	const a = await open('latency');
	const b = await open('latency');
	const frame = new Uint8Array(1024);
	const times: number[] = [];
	let started = 0;
	for (let i = 0; i < WARMUP + FRAMES; i++) {
		const arrived = new Promise<void>((resolve, reject) => {
			const on = (e: MessageEvent) => {
				if (typeof e.data === 'string') return;
				b.removeEventListener('message', on);
				const size = (e.data as ArrayBuffer).byteLength;
				if (size === frame.length) resolve();
				else reject(new Error(`a frame of ${size} bytes arrived`));
			};
			b.addEventListener('message', on);
		});
		if (i === WARMUP) started = performance.now();
		const sent = performance.now();
		a.send(frame);
		await arrived;
		if (i >= WARMUP) times.push(performance.now() - sent);
	}
	// The whole run's time per frame bounds the per-frame times from above.
	const wallMeanMs = (performance.now() - started) / FRAMES;
	a.close();
	b.close();
	times.sort((x, y) => x - y);

	const sockets: WebSocket[] = [];
	for (let i = 0; i < ROOMS; i++) sockets.push(await open(`r${i}`), await open(`r${i}`));
	await Bun.sleep(500);
	const roomsKb = rssKb();
	for (const ws of sockets) ws.close();

	console.log(
		JSON.stringify({
			relay: RELAY_CMD.join(' '),
			p50Ms: +quantile(times, 0.5).toFixed(4),
			p99Ms: +quantile(times, 0.99).toFixed(4),
			wallMeanMs: +wallMeanMs.toFixed(4),
			idleRssMb: +(idleKb / 1024).toFixed(1),
			rooms: ROOMS,
			roomsRssMb: +(roomsKb / 1024).toFixed(1)
		})
	);
} finally {
	relay.kill('SIGTERM');
}
