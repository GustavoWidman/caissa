// Checks a running server's sync in `invite` mode, as two devices of one account would use it.
//
//   bun sync-check.ts <base> setup <invite>   creates an account with the invite, checks the
//                                             invite is then used up, pushes from one device,
//                                             pulls from another, and has them race on a record
//   bun sync-check.ts <base> verify           checks that what setup left is still there, as
//                                             after a restart
//
// The account's keys are fixed, so `verify` finds the account `setup` made.

const [base, phase, invite] = process.argv.slice(2) as [string, 'setup' | 'verify', string?];

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const text = (blob: string) => Buffer.from(blob, 'base64url').toString();
const blob = (s: string) => b64(new TextEncoder().encode(s));

const ID = b64(new Uint8Array(16).fill(1));
const AUTH = b64(new Uint8Array(32).fill(2));
const BEARER = `Bearer ${ID}.${AUTH}`;
const NAMES = [3, 4, 5].map((n) => b64(new Uint8Array(16).fill(n)));

interface Record {
	name: string;
	rev: number;
	seq: number;
	blob: string | null;
}
interface Page {
	epoch: string;
	seq: number;
	next: number;
	records: Record[];
}
interface Pushed {
	epoch: string;
	accepted: { name: string; rev: number; seq: number }[];
	rejected: Record[];
}

async function call<T>(method: string, path: string, body?: unknown, auth = true) {
	const headers: Record<string, string> = { 'content-type': 'application/json' };
	if (auth) headers.authorization = BEARER;
	const response = await fetch(`${base}${path}`, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const raw = await response.text();
	return { status: response.status, body: (raw ? JSON.parse(raw) : null) as T };
}

function expect(ok: boolean, what: string, got?: unknown): asserts ok {
	if (!ok) throw new Error(`${what}${got === undefined ? '' : `: ${JSON.stringify(got)}`}`);
}

/** A device's pull: every page from `since` until it has caught up. */
async function pull(since = 0): Promise<{ epoch: string; seq: number; records: Record[] }> {
	const records: Record[] = [];
	for (;;) {
		const { status, body } = await call<Page>('GET', `/sync/v1/changes?since=${since}`);
		expect(status === 200, 'changes', { status, body });
		records.push(...body.records);
		since = body.next;
		if (since >= body.seq) return { epoch: body.epoch, seq: body.seq, records };
	}
}

const push = (writes: { name: string; base: number; blob: string }[]) =>
	call<Pushed>('POST', '/sync/v1/push', { writes });

async function setup() {
	const mode = await call('GET', '/sync/v1', undefined, false);
	expect(JSON.stringify(mode.body) === '{"signup":"invite"}', 'mode', mode.body);

	const created = await call<{ epoch: string }>(
		'POST',
		'/sync/v1/accounts',
		{ id: ID, auth: AUTH, invite },
		false
	);
	expect(created.status === 201, 'create', created);
	const other = { id: b64(new Uint8Array(16).fill(9)), auth: AUTH, invite };
	const refused = await call<{ error: string }>('POST', '/sync/v1/accounts', other, false);
	expect(
		refused.status === 403 && refused.body.error === 'invite_invalid',
		'reused invite',
		refused
	);

	// The phone pushes three records; the laptop pulls them.
	const first = await push(NAMES.map((name, i) => ({ name, base: 0, blob: blob(`record ${i}`) })));
	expect(first.status === 200 && first.body.accepted.length === 3, 'first push', first);
	const laptop = await pull();
	expect(laptop.epoch === created.body.epoch, 'epoch', laptop);
	const got = laptop.records.map((r) => [r.name, r.rev, text(r.blob!)].join(' '));
	const want = NAMES.map((name, i) => `${name} 1 record ${i}`);
	expect(got.join() === want.join(), 'pulled', got);

	// Both start from rev 1 of the first record; the phone lands first.
	const phone = await push([{ name: NAMES[0], base: 1, blob: blob('phone') }]);
	expect(phone.body.accepted[0]?.rev === 2, 'phone wins', phone.body);
	const lost = await push([{ name: NAMES[0], base: 1, blob: blob('laptop') }]);
	const current = lost.body.rejected[0];
	expect(
		lost.body.accepted.length === 0 && current?.rev === 2 && text(current.blob!) === 'phone',
		'laptop loses with the current version',
		lost.body
	);
	const retry = await push([{ name: NAMES[0], base: current.rev, blob: blob('merged') }]);
	expect(retry.body.accepted[0]?.rev === 3, 'laptop wins on retry', retry.body);
	console.log('sync setup ok');
}

async function verify() {
	const { seq, records } = await pull();
	expect(seq === 5, 'seq', seq);
	const merged = records.find((r) => r.name === NAMES[0]);
	expect(merged?.rev === 3 && text(merged.blob!) === 'merged', 'merged record', merged);
	expect(records.length === 3, 'records', records);
	console.log('sync verify ok');
}

const timeout = setTimeout(() => {
	console.error('timed out');
	process.exit(1);
}, 10_000);
await (phase === 'setup' ? setup() : verify());
clearTimeout(timeout);
