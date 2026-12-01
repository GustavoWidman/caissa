/**
 * Style lint for tracked files under src/. Colours live in tokens, surfaces stay flat and
 * corners stay small:
 *
 * - no `gradient(` in a Svelte or CSS file other than src/app.css;
 * - no raw hex or rgb colour outside the files that define colours;
 * - no `border-radius` (or `--radius-*` token) above 8px, except 50% and 999px.
 *
 * Prints `file:line  rule  text` for each hit and exits 1 when there is any.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const COLOUR_HOMES = new Set([
	'src/app.css',
	'src/lib/board/themes.ts',
	'src/lib/board/board.css',
	'src/lib/ui/classes.ts'
]);

/** A fragment link such as `href="#add"` is not a colour. */
const HEX = /(?<!href=["'])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/i;
const RGB = /\brgba?\(/i;
const RADIUS = /(?:border(?:-[a-z]+)*-radius|--radius[\w-]*)\s*:\s*([^;{}]+)/gi;
const MAX_RADIUS_PX = 8;

function radiusTooLarge(value: string): boolean {
	return value
		.split(/[\s/]+/)
		.filter(Boolean)
		.some((part) => {
			if (part === '50%' || part === '999px') return false;
			const length = /^(\d*\.?\d+)(px|rem|em)$/.exec(part);
			if (!length) return false;
			const px = Number(length[1]) * (length[2] === 'px' ? 1 : 16);
			return px > MAX_RADIUS_PX;
		});
}

const tracked = execFileSync('git', ['ls-files', '-z', 'src'], { encoding: 'utf8' })
	.split('\0')
	.filter((f) => /\.(svelte|css|ts)$/.test(f) && !/\.test\.ts$/.test(f));

const hits: string[] = [];

for (const file of tracked) {
	const styled = /\.(svelte|css)$/.test(file);
	const lines = readFileSync(file, 'utf8').split('\n');
	lines.forEach((line, i) => {
		const report = (rule: string) => hits.push(`${file}:${i + 1}  ${rule}  ${line.trim()}`);
		if (styled && file !== 'src/app.css' && line.includes('gradient(')) report('no-gradient');
		if (!COLOUR_HOMES.has(file) && (HEX.test(line) || RGB.test(line))) report('no-raw-colour');
		for (const [, value] of line.matchAll(RADIUS))
			if (value && radiusTooLarge(value)) report('max-radius');
	});
}

if (hits.length > 0) {
	console.error(hits.join('\n'));
	console.error(`\n${hits.length} style problem${hits.length === 1 ? '' : 's'}`);
	process.exit(1);
}
