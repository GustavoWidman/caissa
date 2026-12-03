import { parseArgs } from 'node:util';
import { DEFAULTS, startRelay } from './server.ts';

type Limit = keyof typeof DEFAULTS;

/** What each limit sets. Its flag is its name in kebab case, such as `--max-rooms`. */
const LIMITS: Record<Limit, string> = {
	maxRooms: 'rooms open at once',
	maxFrameBytes: 'the largest frame a client may send',
	maxSocketsPerClient: 'sockets one client address may hold',
	maxRoomsPerClient: 'rooms one client address may open',
	ratePerSecond: 'messages a socket may send per second on average; the rest are\ndropped',
	rateBurst: 'messages a socket may send in one burst',
	floodMessages:
		'dropped messages a socket may run up, less the rate for each\n' +
		'second, before it is closed as a flood',
	pingMs: 'milliseconds between pings',
	idleSocketMs: 'milliseconds a socket may stay silent before it is closed',
	staleSocketMs:
		'milliseconds a socket may stay silent before a newcomer may take\n' +
		'its place in a full room; never less than two pings',
	idleRoomMs: 'milliseconds a room may forward nothing before it expires',
	loneRoomMs: 'milliseconds a room may hold one socket before it expires',
	backpressureBytes:
		'bytes queued for a socket that reads too slowly past which frames for it\nare dropped'
};

const flagOf = (limit: Limit) => limit.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const COLUMN = 25;
const indent = (text: string) => text.replaceAll('\n', `\n${' '.repeat(COLUMN)}`);
const line = (flag: string, help: string) => {
	const head = `  ${flag}`;
	const gap =
		head.length < COLUMN - 1 ? ' '.repeat(COLUMN - head.length) : `\n${' '.repeat(COLUMN)}`;
	return `${head}${gap}${indent(help)}\n`;
};

const USAGE =
	`usage: caissa-relay [options]\n\n` +
	line('--port <n>', 'port to listen on (default 8790; 0 picks a free one)') +
	line('--host <address>', 'address to listen on (default 127.0.0.1)') +
	line(
		'--origin <origin>',
		'an origin whose pages may connect, such as https://caissa.example.com;\n' +
			'repeat for more, or pass * to allow any'
	) +
	(Object.keys(LIMITS) as Limit[])
		.map((limit) => line(`--${flagOf(limit)} <n>`, `${LIMITS[limit]} (default ${DEFAULTS[limit]})`))
		.join('') +
	line(
		'--client-ip-header <name>',
		"the header a proxy in front writes the client's address into, such\n" +
			'as X-Real-IP; trust it only when nothing but that proxy reaches the\n' +
			"relay. Without it, the client is the socket's peer address"
	) +
	line(
		'--stats',
		'serve the counts of rooms, sockets and dropped frames as JSON at\n' +
			'/relay/stats, for tests; without it that path answers 404'
	);

const { values } = parseArgs({
	options: {
		port: { type: 'string', default: '8790' },
		host: { type: 'string', default: '127.0.0.1' },
		origin: { type: 'string', multiple: true, default: [] },
		...Object.fromEntries(
			(Object.keys(LIMITS) as Limit[]).map((limit) => [flagOf(limit), { type: 'string' } as const])
		),
		'client-ip-header': { type: 'string' },
		stats: { type: 'boolean', default: false },
		help: { type: 'boolean', short: 'h' }
	}
});

if (values.help) {
	process.stdout.write(USAGE);
	process.exit(0);
}

function whole(name: string, text: unknown): number | undefined {
	if (text === undefined) return undefined;
	const n = Number(text);
	if (typeof text !== 'string' || !Number.isInteger(n) || n < 0) {
		process.stderr.write(`--${name} expects a whole number\n${USAGE}`);
		process.exit(2);
	}
	return n;
}

if (values.origin.length === 0) {
	process.stderr.write(`at least one --origin is required\n${USAGE}`);
	process.exit(2);
}

const limits = Object.fromEntries(
	(Object.keys(LIMITS) as Limit[]).map((limit) => [
		limit,
		whole(flagOf(limit), values[flagOf(limit) as keyof typeof values])
	])
) as Partial<Record<Limit, number>>;

const relay = startRelay({
	...limits,
	port: whole('port', values.port)!,
	hostname: values.host,
	allowedOrigins: values.origin,
	clientIpHeader: values['client-ip-header'],
	serveStats: values.stats
});

console.log(`caissa relay listening on ${relay.url.origin}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const)
	process.on(signal, () => void relay.stop().then(() => process.exit(0)));
