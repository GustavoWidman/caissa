// Opens two sockets in one room of a running relay and passes a frame between them, then
// checks that a page from another origin, and a token for another room, are refused.
// Usage: bun relay-check.ts <ws-base> <origin>
import { createHash } from 'node:crypto';

const [base, origin] = process.argv.slice(2) as [string, string];

// Any well-formed token names its own room: the first 16 bytes of its SHA-256.
const TOKEN = 'vm-check-admission-token';
const ROOM = createHash('sha256').update(TOKEN).digest().subarray(0, 16).toString('base64url');

type WithHeaders = new (
	url: string,
	options?: { headers: Record<string, string>; protocols: string[] }
) => WebSocket;

function open(from: string, token = TOKEN): Promise<WebSocket> {
	const ws = new (WebSocket as unknown as WithHeaders)(`${base}/relay/${ROOM}`, {
		headers: { Origin: from },
		protocols: ['caissa.v1', `t.${token}`]
	});
	ws.binaryType = 'arraybuffer';
	return new Promise((resolve, reject) => {
		ws.addEventListener('open', () => resolve(ws), { once: true });
		ws.addEventListener('error', () => reject(new Error(`refused for ${from}`)), { once: true });
	});
}

const timeout = setTimeout(() => {
	console.error('timed out');
	process.exit(1);
}, 10_000);

const a = await open(origin);
const b = await open(origin);
const frame = new Promise<Uint8Array>((resolve) =>
	b.addEventListener('message', (e) => {
		if (typeof e.data !== 'string') resolve(new Uint8Array(e.data as ArrayBuffer));
	})
);
a.send(new Uint8Array([1, 2, 3, 4]));
const got = await frame;
if (got.join() !== '1,2,3,4') throw new Error(`got ${got.join()}`);

const refused = await open('https://elsewhere.test').then(
	() => false,
	() => true
);
if (!refused) throw new Error('a foreign origin was let in');

const stranger = await open(origin, 'a-token-for-another-room').then(
	() => false,
	() => true
);
if (!stranger) throw new Error('a token for another room was let in');

a.close();
b.close();
clearTimeout(timeout);
console.log('relay ok');
