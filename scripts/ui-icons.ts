/**
 * Writes the interface icons into src/lib/ui/icons.ts from Phosphor (MIT): each icon's path in
 * the bold weight, and in the fill weight for a control that is on or a primary action. The
 * license goes beside them, in icons.MIT.txt.
 *
 *   bun scripts/ui-icons.ts
 *
 * The icons come from a pinned release of @phosphor-icons/core, whose tarball must match the
 * integrity below. The pawn is caissa's own, drawn on Phosphor's 256-unit grid.
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';

const TARBALL = 'https://registry.npmjs.org/@phosphor-icons/core/-/core-2.1.1.tgz';
const INTEGRITY =
	'sha512-v4ARvrip4qBCImOE5rmPUylOEK4iiED9ZyKjcvzuezqMaiRASCHKcRIuvvxL/twvLpkfnEODCOJp5dM4eZilxQ==';
const OUT = resolve(import.meta.dirname, '../src/lib/ui/icons.ts');
const LICENSE = resolve(import.meta.dirname, '../src/lib/ui/icons.MIT.txt');

/** Each icon of the app by its name, and the Phosphor icon drawn for it. */
const PHOSPHOR = {
	board: 'checkerboard',
	analysis: 'chart-bar',
	games: 'list-bullets',
	puzzle: 'puzzle-piece',
	eye: 'eye',
	settings: 'gear-six',
	home: 'house',
	flip: 'arrows-down-up',
	first: 'caret-line-left',
	prev: 'caret-left',
	next: 'caret-right',
	last: 'caret-line-right',
	undo: 'arrow-u-up-left',
	hint: 'lightbulb',
	flag: 'flag',
	close: 'x',
	alert: 'warning',
	plus: 'plus',
	check: 'check',
	download: 'download-simple',
	upload: 'upload-simple',
	trash: 'trash',
	volume: 'speaker-high',
	mute: 'speaker-slash',
	pencil: 'pencil-simple',
	more: 'dots-three',
	chevron: 'caret-right',
	sun: 'sun',
	moon: 'moon',
	trophy: 'trophy',
	bolt: 'lightning',
	clock: 'clock',
	book: 'book-open',
	handshake: 'handshake',
	link: 'link',
	copy: 'copy',
	lock: 'lock',
	key: 'key',
	camera: 'camera',
	share: 'export',
	collapse: 'sidebar-simple',
	expand: 'sidebar-simple',
	sync: 'arrows-clockwise',
	info: 'info',
	data: 'database',
	crown: 'crown',
	target: 'target',
	user: 'user',
	users: 'users',
	palette: 'palette',
	sparkle: 'sparkle',
	hourglass: 'hourglass',
	fire: 'fire',
	trend: 'trend-up',
	robot: 'robot',
	star: 'star',
	sword: 'sword',
	medal: 'medal',
	ruler: 'ruler',
	mate: 'hash'
} as const;

/** A pawn: head, collar, body and base, solid in both weights. */
const PAWN =
	'M92,76a36,36,0,1,0,72,0a36,36,0,1,0,-72,0ZM96,120h64a8,8,0,0,1,0,16H96a8,8,0,0,1,0-16ZM108,140h40c2,26,12,44,32,58H76c20-14,30-32,32-58ZM64,204H192a8,8,0,0,1,8,8v4a8,8,0,0,1-8,8H64a8,8,0,0,1-8-8v-4A8,8,0,0,1,64,204Z';

const res = await fetch(TARBALL);
if (!res.ok) throw new Error(`${TARBALL}: HTTP ${res.status}`);
const bytes = new Uint8Array(await res.arrayBuffer());
const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
if (integrity !== INTEGRITY) throw new Error(`integrity ${integrity}, expected ${INTEGRITY}`);

const dir = mkdtempSync(join(tmpdir(), 'phosphor-'));
try {
	writeFileSync(join(dir, 'core.tgz'), bytes);
	const tar = Bun.spawnSync(['tar', 'xzf', 'core.tgz'], { cwd: dir });
	if (tar.exitCode !== 0) throw new Error(`tar: ${tar.stderr.toString()}`);

	/** The one path of a Phosphor icon in a weight. */
	const path = (icon: string, weight: 'bold' | 'fill') => {
		const svg = readFileSync(join(dir, `package/assets/${weight}/${icon}-${weight}.svg`), 'utf8');
		const paths = [...svg.matchAll(/<path d="([^"]+)"\/>/g)].map((m) => m[1]!);
		if (paths.length !== 1 || /<(?!path|svg|\/)/.test(svg))
			throw new Error(`${icon}-${weight}: not one path`);
		return paths[0]!;
	};

	const table: Record<string, { bold: string; fill: string }> = {
		pawn: { bold: PAWN, fill: PAWN }
	};
	for (const [name, icon] of Object.entries(PHOSPHOR))
		table[name] = { bold: path(icon, 'bold'), fill: path(icon, 'fill') };
	writeFileSync(LICENSE, readFileSync(join(dir, 'package/LICENSE')));

	const source = `// Written by scripts/ui-icons.ts from Phosphor Icons 2.1.1, under the MIT License: see
// icons.MIT.txt beside this file.

/** Each icon's path on a 256-unit grid, in the bold weight and the fill weight. */
export const ICONS = ${JSON.stringify(table)} as const;

export type IconName = keyof typeof ICONS;
`;
	const config = await resolveConfig(OUT);
	writeFileSync(OUT, await format(source, { ...config, filepath: OUT }));
	console.log(`${Object.keys(table).length} icons in ${OUT}`);
} finally {
	rmSync(dir, { recursive: true, force: true });
}
