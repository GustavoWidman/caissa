/**
 * Writes the display face, Figtree, into static/fonts/: its Latin subset as one variable-weight
 * WOFF2 and its license beside it. Titles, buttons, names, big numbers and clocks are set in it
 * (`--font-display` in src/app.css); body text stays in the system face.
 *
 *   bun scripts/display-font.ts
 *
 * The files come from a pinned release of the Fontsource package and must match the hashes
 * below; a new release means new hashes, checked by hand, here.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SOURCE = 'https://cdn.jsdelivr.net/npm/@fontsource-variable/figtree@5.2.10';
const OUT = resolve(import.meta.dirname, '../static/fonts');

const FILES = [
	{
		from: 'files/figtree-latin-wght-normal.woff2',
		to: 'figtree-latin-wght.woff2',
		sha256: '4ba7d3d096695818fe0686be4f1e82c6b05134e18a22260336130335027462dd'
	},
	{
		from: 'LICENSE',
		to: 'figtree.OFL.txt',
		sha256: 'ee23e6c84000126692e112ff067b456470493349f993ceaa8b4d3766dd6fad5d'
	}
] as const;

mkdirSync(OUT, { recursive: true });
for (const file of FILES) {
	const res = await fetch(`${SOURCE}/${file.from}`);
	if (!res.ok) throw new Error(`${file.from}: HTTP ${res.status}`);
	const bytes = new Uint8Array(await res.arrayBuffer());
	const hash = createHash('sha256').update(bytes).digest('hex');
	if (hash !== file.sha256)
		throw new Error(`${file.from}: sha256 ${hash}, expected ${file.sha256}`);
	writeFileSync(resolve(OUT, file.to), bytes);
	console.log(`${file.to}: ${bytes.length} bytes`);
}
