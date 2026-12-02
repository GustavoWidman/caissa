import { parseArgs } from 'node:util';
import { DEFAULTS, startRelay } from './server.ts';

const USAGE = `usage: caissa-relay [options]

  --port <n>             port to listen on (default 8790; 0 picks a free one)
  --host <address>       address to listen on (default 127.0.0.1)
  --origin <origin>      an origin whose pages may connect, such as https://caissa.example.com;
                         repeat for more, or pass * to allow any
  --max-rooms <n>        rooms open at once (default ${DEFAULTS.maxRooms})
  --max-frame-bytes <n>  the largest frame a client may send (default ${DEFAULTS.maxFrameBytes})
  --max-sockets-per-client <n>
                         sockets one client address may hold (default ${DEFAULTS.maxSocketsPerClient})
  --max-rooms-per-client <n>
                         rooms one client address may open (default ${DEFAULTS.maxRoomsPerClient})
  --client-ip-header <name>
                         the header a proxy in front writes the client's address into, such
                         as X-Real-IP; trust it only when nothing but that proxy reaches the
                         relay. Without it, the client is the socket's peer address
`;

const { values } = parseArgs({
	options: {
		port: { type: 'string', default: '8790' },
		host: { type: 'string', default: '127.0.0.1' },
		origin: { type: 'string', multiple: true, default: [] },
		'max-rooms': { type: 'string' },
		'max-frame-bytes': { type: 'string' },
		'max-sockets-per-client': { type: 'string' },
		'max-rooms-per-client': { type: 'string' },
		'client-ip-header': { type: 'string' },
		help: { type: 'boolean', short: 'h' }
	}
});

if (values.help) {
	process.stdout.write(USAGE);
	process.exit(0);
}

function whole(name: string, text: string | undefined): number | undefined {
	if (text === undefined) return undefined;
	const n = Number(text);
	if (!Number.isInteger(n) || n < 0) {
		process.stderr.write(`--${name} expects a whole number\n${USAGE}`);
		process.exit(2);
	}
	return n;
}

if (values.origin.length === 0) {
	process.stderr.write(`at least one --origin is required\n${USAGE}`);
	process.exit(2);
}

const relay = startRelay({
	port: whole('port', values.port)!,
	hostname: values.host,
	allowedOrigins: values.origin,
	maxRooms: whole('max-rooms', values['max-rooms']),
	maxFrameBytes: whole('max-frame-bytes', values['max-frame-bytes']),
	maxSocketsPerClient: whole('max-sockets-per-client', values['max-sockets-per-client']),
	maxRoomsPerClient: whole('max-rooms-per-client', values['max-rooms-per-client']),
	clientIpHeader: values['client-ip-header']
});

console.log(`caissa relay listening on ${relay.url.origin}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const)
	process.on(signal, () => void relay.stop().then(() => process.exit(0)));
