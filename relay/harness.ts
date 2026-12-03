import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

/**
 * Runs a relay as its own process, for tests that speak to it only over the network, so the same
 * tests hold any program that implements the relay.
 *
 * The program is `CAISSA_RELAY_CMD`, split on whitespace, or `bun relay/main.ts` without it; it
 * runs from the repository's root. It must take the flags below, listen on `--port` at
 * `127.0.0.1`, and answer `/relay/health` once it is ready.
 *
 * Only the unit test of `clientOfAddress` in `server.test.ts` runs in-process, against the Bun
 * relay's own code, whatever the command.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The command that runs a relay, before its flags. */
export const RELAY_CMD: readonly string[] = process.env.CAISSA_RELAY_CMD?.trim().split(/\s+/) ?? [
	'bun',
	fileURLToPath(new URL('main.ts', import.meta.url))
];

/** The flags a relay takes. Each limit's flag is its name in kebab case, such as `--ping-ms`. */
export interface RelayFlags {
	/** Origins whose pages may connect; `*` allows any. */
	readonly origins: readonly string[];
	readonly clientIpHeader?: string;
	/** Serve the counts at `/relay/stats`. */
	readonly stats?: boolean;
	readonly maxFrameBytes?: number;
	readonly maxRooms?: number;
	readonly ratePerSecond?: number;
	readonly rateBurst?: number;
	readonly floodMessages?: number;
	readonly pingMs?: number;
	readonly idleSocketMs?: number;
	readonly staleSocketMs?: number;
	readonly idleRoomMs?: number;
	readonly loneRoomMs?: number;
	readonly backpressureBytes?: number;
	readonly maxSocketsPerClient?: number;
	readonly maxRoomsPerClient?: number;
}

/** The command-line arguments for a relay on `port` with these flags. */
export function relayArgs(port: number, { origins, stats, ...rest }: RelayFlags): string[] {
	const args = ['--port', String(port), '--host', '127.0.0.1'];
	for (const origin of origins) args.push('--origin', origin);
	if (stats) args.push('--stats');
	for (const [name, value] of Object.entries(rest))
		if (value !== undefined)
			args.push(`--${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, String(value));
	return args;
}

export interface Stats {
	readonly rooms: number;
	readonly sockets: number;
	/** Frames dropped, over a rate limit or for a socket that read too slowly. */
	readonly dropped: number;
}

export interface RunningRelay {
	readonly url: URL;
	readonly port: number;
	/** The relay's counts, from `/relay/stats`; it must run with `stats`. */
	stats(): Promise<Stats>;
	stop(): Promise<void>;
}

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});
}

/** Starts a relay on a free port and resolves once it answers its health check. */
export async function startRelay(flags: RelayFlags): Promise<RunningRelay> {
	const port = await freePort();
	const [command, ...prefix] = RELAY_CMD;
	const child = spawn(command!, [...prefix, ...relayArgs(port, flags)], {
		cwd: ROOT,
		stdio: ['ignore', 'ignore', 'inherit']
	});
	const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
	let gone = false;
	void exited.then(() => (gone = true));
	child.once('error', () => (gone = true));

	const url = new URL(`http://127.0.0.1:${port}`);
	const deadline = Date.now() + 10_000;
	for (;;) {
		if (gone) throw new Error(`the relay \`${RELAY_CMD.join(' ')}\` exited before it was ready`);
		if (Date.now() > deadline) {
			child.kill('SIGKILL');
			throw new Error(`the relay \`${RELAY_CMD.join(' ')}\` never answered its health check`);
		}
		const ok = await fetch(new URL('/relay/health', url)).then(
			(res) => res.ok,
			() => false
		);
		if (ok) break;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}

	return {
		url,
		port,
		async stats() {
			const res = await fetch(new URL('/relay/stats', url));
			if (!res.ok) throw new Error(`/relay/stats answered ${res.status}`);
			return (await res.json()) as Stats;
		},
		async stop() {
			if (gone) return;
			child.kill('SIGTERM');
			const late = setTimeout(() => child.kill('SIGKILL'), 5_000);
			await exited;
			clearTimeout(late);
		}
	};
}
