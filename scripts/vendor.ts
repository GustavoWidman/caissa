/**
 * Copies the single-threaded Stockfish 19 lite build from node_modules into static/engine/,
 * where the app loads it as a web worker. Safe to rerun: it skips files already current.
 *
 * The script goes out with a line before it. Stockfish leaves its WebAssembly failing to load or
 * start, as for want of memory, as a rejected promise that nothing handles, which the page never
 * hears of: the engine would never answer. Thrown again, the failure is an error on the worker.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const REPORT_FAILURE = `self.addEventListener('unhandledrejection', (event) => {
	throw event.reason;
});
`;
const COPIES = [
	{
		from: 'node_modules/stockfish/bin',
		to: 'static/engine',
		files: { 'stockfish-19-lite-single.js': REPORT_FAILURE, 'stockfish-19-lite-single.wasm': '' }
	}
];

for (const { from: src, to: out, files } of COPIES) {
	mkdirSync(join(ROOT, out), { recursive: true });
	for (const [name, prelude] of Object.entries(files))
		copy(join(ROOT, src, name), join(ROOT, out, name), prelude);
}

function copy(from: string, to: string, prelude: string) {
	const data = Buffer.concat([Buffer.from(prelude), readFileSync(from)]);
	const current = (() => {
		try {
			return statSync(to).size === data.length;
		} catch {
			return false;
		}
	})();
	// A plain write, not a copy: under nix the source is read-only and a copy keeps that mode,
	// which later breaks the build copying static/ into its output a second time.
	if (!current) writeFileSync(to, data);
}
