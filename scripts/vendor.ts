/**
 * Copies the single-threaded Stockfish 19 lite build from node_modules into static/engine/,
 * where the app loads it as a web worker, and onnxruntime's WebAssembly build into static/maia/,
 * beside the Maia model. Safe to rerun: it skips files already current.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const COPIES = [
	{
		from: 'node_modules/stockfish/bin',
		to: 'static/engine',
		files: ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']
	},
	{
		from: 'node_modules/onnxruntime-web/dist',
		to: 'static/maia',
		files: ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']
	}
];

for (const { from: src, to: out, files } of COPIES) {
	mkdirSync(join(ROOT, out), { recursive: true });
	for (const name of files) copy(join(ROOT, src, name), join(ROOT, out, name));
}

function copy(from: string, to: string) {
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
