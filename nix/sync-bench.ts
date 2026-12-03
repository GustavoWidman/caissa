// Times one account's first sync against a fresh `caissa serve`: a device pushes 2,000 games of
// 1 KB and 3,000 puzzles of 600 bytes in batches, then a second device pulls them all. Prints
// each step's time, the server's peak resident memory and CPU time, and the median and range
// over the runs.
//
//   bun nix/sync-bench.ts <path to caissa> [runs=5] [batch=200]

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [binary, runsArg = '5', batchArg = '200'] = process.argv.slice(2) as [
	string,
	string?,
	string?
];
const RUNS = Number(runsArg);
const BATCH = Number(batchArg);
const GAMES = 2000;
const PUZZLES = 3000;
const PORT = 18_900;

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

/** Kilobytes resident and seconds of CPU the process has used, from ps. */
function sample(pid: number): { rssKb: number; cpuS: number } {
	const out = spawnSync('ps', ['-o', 'rss=,time=', '-p', String(pid)])
		.stdout.toString()
		.trim();
	if (!out) return { rssKb: 0, cpuS: 0 };
	const [rss, time] = out.split(/\s+/) as [string, string];
	const parts = time.split(/[:.]/).map(Number);
	// [[hh:]mm:]ss[.cc]
	const [cs, s, m, h] = [...parts].reverse() as [number, number, number?, number?];
	const fraction = time.includes('.') ? cs / 100 : 0;
	const seconds = time.includes('.')
		? s + 60 * (m ?? 0) + 3600 * (h ?? 0)
		: cs + 60 * s + 3600 * (m ?? 0);
	return { rssKb: Number(rss), cpuS: seconds + fraction };
}

async function waitFor(url: string) {
	for (let i = 0; i < 200; i++) {
		try {
			if ((await fetch(url)).ok) return;
		} catch {}
		await Bun.sleep(25);
	}
	throw new Error(`no answer from ${url}`);
}

async function run() {
	const dir = mkdtempSync(join(tmpdir(), 'caissa-bench-'));
	const server = spawn(
		binary,
		[
			'serve',
			'--port',
			String(PORT),
			'--origin',
			'*',
			'--signup',
			'open',
			'--db',
			join(dir, 'caissa.db')
		],
		{ stdio: 'ignore' }
	);
	const base = `http://127.0.0.1:${PORT}`;
	let peakKb = 0;
	const sampling = setInterval(() => {
		peakKb = Math.max(peakKb, sample(server.pid!).rssKb);
	}, 10);
	let errors = 0;
	try {
		await waitFor(`${base}/sync/v1`);
		const id = b64(randomBytes(16));
		const auth = b64(randomBytes(32));
		const headers = { authorization: `Bearer ${id}.${auth}`, 'content-type': 'application/json' };
		const created = await fetch(`${base}/sync/v1/accounts`, {
			method: 'POST',
			headers,
			body: JSON.stringify({ id, auth })
		});
		if (created.status !== 201) throw new Error(`create: ${created.status}`);

		// Blobs are encrypted, so random bytes stand for them.
		const records = [
			...Array.from({ length: GAMES }, () => ({ name: b64(randomBytes(16)), size: 1024 })),
			...Array.from({ length: PUZZLES }, () => ({ name: b64(randomBytes(16)), size: 600 }))
		].map((r) => ({ name: r.name, base: 0, blob: b64(randomBytes(r.size)) }));
		const sent = new Map(records.map((r) => [r.name, r.blob]));

		const cpu0 = sample(server.pid!).cpuS;
		const pushStart = performance.now();
		let accepted = 0;
		for (let i = 0; i < records.length; i += BATCH) {
			const response = await fetch(`${base}/sync/v1/push`, {
				method: 'POST',
				headers,
				body: JSON.stringify({ writes: records.slice(i, i + BATCH) })
			});
			if (!response.ok) {
				errors++;
				continue;
			}
			const body = (await response.json()) as { accepted: unknown[]; rejected: unknown[] };
			accepted += body.accepted.length;
			errors += body.rejected.length;
		}
		const pushMs = performance.now() - pushStart;
		const cpu1 = sample(server.pid!).cpuS;

		// A second device of the same account pulls from nothing.
		const pullStart = performance.now();
		let since = 0;
		let pages = 0;
		let matched = 0;
		for (;;) {
			const response = await fetch(`${base}/sync/v1/changes?since=${since}`, { headers });
			if (!response.ok) {
				errors++;
				break;
			}
			const page = (await response.json()) as {
				seq: number;
				next: number;
				records: { name: string; blob: string }[];
			};
			pages++;
			for (const r of page.records) if (sent.get(r.name) === r.blob) matched++;
			since = page.next;
			if (since >= page.seq) break;
		}
		const pullMs = performance.now() - pullStart;
		const cpu2 = sample(server.pid!).cpuS;
		peakKb = Math.max(peakKb, sample(server.pid!).rssKb);

		if (accepted !== records.length || matched !== records.length) errors++;
		return {
			pushMs,
			pullMs,
			peakMb: peakKb / 1024,
			pushCpuS: cpu1 - cpu0,
			pullCpuS: cpu2 - cpu1,
			accepted,
			matched,
			pages,
			errors
		};
	} finally {
		clearInterval(sampling);
		const exited = new Promise((resolve) => server.once('exit', resolve));
		if (server.exitCode === null && server.signalCode === null) {
			server.kill('SIGTERM');
			await exited;
		}
		rmSync(dir, { recursive: true, force: true });
	}
}

const results = [];
for (let i = 0; i < RUNS; i++) {
	const r = await run();
	results.push(r);
	console.log(
		`run ${i + 1}: push ${r.pushMs.toFixed(0)} ms (server cpu ${r.pushCpuS.toFixed(2)} s), ` +
			`pull ${r.pullMs.toFixed(0)} ms in ${r.pages} pages (server cpu ${r.pullCpuS.toFixed(2)} s), ` +
			`peak ${r.peakMb.toFixed(1)} MB, accepted ${r.accepted}, pulled intact ${r.matched}, errors ${r.errors}`
	);
}

const summary = (key: 'pushMs' | 'pullMs' | 'peakMb') => {
	const values = results.map((r) => r[key]).sort((a, b) => a - b);
	const median = values[Math.floor(values.length / 2)]!;
	return `${median.toFixed(1)} (range ${values[0]!.toFixed(1)} to ${values.at(-1)!.toFixed(1)})`;
};
console.log(`batch ${BATCH}, ${RUNS} runs, medians:`);
console.log(`  push ms  ${summary('pushMs')}`);
console.log(`  pull ms  ${summary('pullMs')}`);
console.log(`  peak MB  ${summary('peakMb')}`);
if (results.some((r) => r.errors > 0)) process.exit(1);
