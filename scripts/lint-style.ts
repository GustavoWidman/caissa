/**
 * Style lint for the files under src/. Colours live in tokens, surfaces stay flat and
 * corners stay small:
 *
 * - no `gradient(` in a Svelte or CSS file other than src/app.css;
 * - no raw hex or rgb colour outside the files that define colours;
 * - no `border-radius` (or `--radius-*` token) above 8px, except 50% and 999px;
 * - no `:hover` outside `@media (hover: hover)`, since a tap on a touch screen leaves it on.
 *
 * Prints `file:line  rule  text` for each hit and exits 1 when there is any.
 */
import { readdirSync, readFileSync } from 'node:fs';

const COLOUR_HOMES = new Set([
	'src/app.css',
	'src/lib/board/themes.ts',
	'src/lib/board/board.css',
	'src/lib/ui/classes.ts'
]);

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

// A directory walk rather than `git ls-files`: the nix check runs without git or a checkout.
const sources = readdirSync('src', { recursive: true, encoding: 'utf8' })
	.map((f) => `src/${f.replaceAll('\\', '/')}`)
	.filter((f) => /\.(svelte|css|ts)$/.test(f) && !/\.test\.ts$/.test(f))
	.sort();

const hits: string[] = [];

for (const file of sources) {
	const styled = /\.(svelte|css)$/.test(file);
	const lines = readFileSync(file, 'utf8').split('\n');
	/** The open CSS blocks, true for each `@media (hover: hover)`. */
	const blocks: boolean[] = [];
	let css = file.endsWith('.css');
	lines.forEach((line, i) => {
		const report = (rule: string) => hits.push(`${file}:${i + 1}  ${rule}  ${line.trim()}`);
		if (styled && file !== 'src/app.css' && line.includes('gradient(')) report('no-gradient');
		if (line.startsWith('<style')) css = true;
		if (line.startsWith('</style')) css = false;
		if (css && line.includes(':hover') && !blocks.includes(true)) report('hover-query');
		if (css)
			for (const char of line.match(/[{}]/g) ?? [])
				if (char === '{') blocks.push(line.includes('@media (hover: hover)'));
				else blocks.pop();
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
