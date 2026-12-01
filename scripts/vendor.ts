/**
 * Copies the two Stockfish 19 lite builds from node_modules into static/engine/, where the
 * app loads them as web workers. The threaded build needs a cross-origin isolated page;
 * the single-threaded build runs anywhere. Safe to rerun: it skips files already current.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'node_modules/stockfish/bin');
const OUT = join(ROOT, 'static/engine');
const FILES = [
	'stockfish-19-lite.js',
	'stockfish-19-lite.wasm',
	'stockfish-19-lite-single.js',
	'stockfish-19-lite-single.wasm'
];

mkdirSync(OUT, { recursive: true });
for (const name of FILES) {
	const from = join(SRC, name);
	const to = join(OUT, name);
	const current = (() => {
		try {
			return statSync(to).size === statSync(from).size;
		} catch {
			return false;
		}
	})();
	// A plain write, not a copy: under nix the source is read-only and a copy keeps that mode,
	// which later breaks the build copying static/ into its output a second time.
	if (!current) writeFileSync(to, readFileSync(from));
}
