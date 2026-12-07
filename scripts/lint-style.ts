/**
 * Style lint for the files under src/. Colours, gradients and shadows of raised controls live in
 * tokens, and corners stay small:
 *
 * - no `gradient(` in a Svelte or CSS file other than src/app.css, whose tokens hold them;
 * - no raw hex or rgb colour outside the files that define colours;
 * - no `border-radius` (or `--radius-*` token) above 10px, except 50% and 999px;
 * - no `:hover` outside `@media (hover: hover)`, since a tap on a touch screen leaves it on.
 *
 * Weights, line heights, stacking, motion and control transitions come from the tokens in
 * src/app.css. Outside that file a ratchet counts the values written by hand:
 *
 * - `weight`: a `font-weight` that is a number;
 * - `leading`: a `line-height` that is a number;
 * - `z-index`: a `z-index` that is a number;
 * - `motion`: a duration in `ms` or `s`, or a `cubic-bezier(`, in CSS, and a Svelte transition
 *   or tween `duration` that is a number;
 * - `transition-list`: a `transition` that lists a control's colours by hand rather than through
 *   `var(--transition-control)`;
 * - `main-thread-motion`: a `transition` or `@keyframes` that moves something by a property the
 *   compositor cannot run (only `transform`, `translate`, `rotate`, `scale`, `opacity`, `filter`
 *   and `backdrop-filter` can), and a Svelte `slide`, which animates the height. Such an animation
 *   lays out or paints the page on every frame, on the main thread, which renders at no more than
 *   60 Hz on an iPhone whose display runs at 120. A control's colour fade through
 *   `var(--transition-control)` is not counted.
 *
 * scripts/lint-style-allow.json holds each file's allowance per rule. A file over its allowance
 * fails, and so does one under it, so the allowance only ever comes down: `--ratchet` lowers
 * every allowance to the file's count.
 *
 * Prints `file:line  rule  text` for each hit and exits 1 when there is any.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const COLOUR_HOMES = new Set([
	'src/app.css',
	'src/lib/board/themes.ts',
	'src/lib/board/board.css',
	'src/lib/ui/classes.ts'
]);

const HEX = /(?<!href=["'])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/i;
const RGB = /\brgba?\(/i;
const RADIUS = /(?:border(?:-[a-z]+)*-radius|--radius[\w-]*)\s*:\s*([^;{}]+)/gi;
const MAX_RADIUS_PX = 10;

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

const ALLOW_FILE = 'scripts/lint-style-allow.json';
type Ratchet =
	'weight' | 'leading' | 'z-index' | 'motion' | 'transition-list' | 'main-thread-motion';
const RATCHETS: Ratchet[] = [
	'weight',
	'leading',
	'z-index',
	'motion',
	'transition-list',
	'main-thread-motion'
];
const allowed: Record<string, Partial<Record<Ratchet, number>>> = JSON.parse(
	readFileSync(ALLOW_FILE, 'utf8')
);
const counted: Record<string, Partial<Record<Ratchet, { line: number; text: string }[]>>> = {};

const NUMBER = /^-?\d*\.?\d+$/;
const DURATION = /(?<![\w-])\d*\.?\d+m?s\b|cubic-bezier\(/;
const SCRIPT_DURATION = /\bduration:[^,}]*?\d{2,}/;
/** What the compositor animates; `visibility` only flips, at a keyframe. */
const OFF_MAIN = new Set([
	'transform',
	'translate',
	'rotate',
	'scale',
	'opacity',
	'filter',
	'backdrop-filter',
	'visibility'
]);
/** The properties a `transition` value names, leaving out `var(...)` lists of them. */
const transitioned = (value: string) =>
	value
		.split(/,(?![^(]*\))/)
		.map((item) => item.trim().split(/\s+/)[0]!)
		.filter((name) => name && !name.startsWith('var(') && name !== 'none');
const SVELTE_SLIDE = /\b(?:in|out|transition):slide\b/;
const CONTROL_PROPERTIES =
	/(?:^|[\s,])(?:background-color|background|color|border-color|box-shadow)\s/;

const hits: string[] = [];

for (const file of sources) {
	const styled = /\.(svelte|css)$/.test(file);
	const lines = readFileSync(file, 'utf8').split('\n');
	/** The open CSS blocks, true for each `@media (hover: hover)`. */
	const blocks: boolean[] = [];
	let css = file.endsWith('.css');
	/** The depth of the open `@keyframes` block, if any. */
	let keyframes: number | null = null;
	/** A `transition` declaration that runs over several lines, until its `;`. */
	let transition: { line: number; value: string } | null = null;
	const ratchet = (rule: Ratchet, line: number, text: string) => {
		if (file === 'src/app.css') return;
		((counted[file] ??= {})[rule] ??= []).push({ line, text: text.trim() });
	};
	lines.forEach((line, i) => {
		const report = (rule: string) => hits.push(`${file}:${i + 1}  ${rule}  ${line.trim()}`);
		if (css) {
			for (const [, property, value] of line.matchAll(
				/(?<![\w-])(font-weight|line-height|z-index)\s*:\s*([^;{}]+)/g
			)) {
				const rule = { 'font-weight': 'weight', 'line-height': 'leading', 'z-index': 'z-index' }[
					property!
				] as Ratchet;
				if (NUMBER.test(value!.trim())) ratchet(rule, i + 1, line);
			}
			const declaration = /(?<![\w-])transition\s*:(.*)$/.exec(line);
			if (declaration) transition = { line: i + 1, value: '' };
			if (transition) {
				transition.value += ` ${declaration ? declaration[1] : line}`;
				if (transition.value.includes(';') || line.trim().endsWith('}')) {
					const value = transition.value.split(';')[0]!;
					if (DURATION.test(value)) ratchet('motion', transition.line, value);
					if (!value.includes('--transition-control') && CONTROL_PROPERTIES.test(` ${value} `))
						ratchet('transition-list', transition.line, value);
					if (transitioned(value).some((name) => !OFF_MAIN.has(name)))
						ratchet('main-thread-motion', transition.line, value);
					transition = null;
				}
			} else if (DURATION.test(line.replace(/\/\*.*?\*\//g, '')) && !line.includes('--'))
				ratchet('motion', i + 1, line);
			if (line.includes('@keyframes')) keyframes = blocks.length;
			else if (keyframes !== null && blocks.length > keyframes + 1)
				for (const [, property] of line.matchAll(/(?:^|[{;])\s*([a-z-]+)\s*:/g))
					if (!OFF_MAIN.has(property!)) ratchet('main-thread-motion', i + 1, line);
		} else if (SCRIPT_DURATION.test(line)) ratchet('motion', i + 1, line);
		if (!css && SVELTE_SLIDE.test(line)) ratchet('main-thread-motion', i + 1, line);
		if (styled && file !== 'src/app.css' && line.includes('gradient(')) report('no-gradient');
		if (line.startsWith('<style')) css = true;
		if (line.startsWith('</style')) css = false;
		if (css && line.includes(':hover') && !blocks.includes(true)) report('hover-query');
		if (css)
			for (const char of line.match(/[{}]/g) ?? [])
				if (char === '{') blocks.push(line.includes('@media (hover: hover)'));
				else if (blocks.pop() !== undefined && blocks.length === keyframes) keyframes = null;
		if (!COLOUR_HOMES.has(file) && (HEX.test(line) || RGB.test(line))) report('no-raw-colour');
		for (const [, value] of line.matchAll(RADIUS))
			if (value && radiusTooLarge(value)) report('max-radius');
	});
}

if (process.argv.includes('--ratchet')) {
	for (const [file, rules] of Object.entries(allowed))
		for (const rule of Object.keys(rules) as Ratchet[]) {
			const count = counted[file]?.[rule]?.length ?? 0;
			if (count < rules[rule]!) rules[rule] = count;
			if (rules[rule] === 0) delete rules[rule];
		}
	for (const file of Object.keys(allowed))
		if (Object.keys(allowed[file]!).length === 0) delete allowed[file];
	writeFileSync(ALLOW_FILE, `${JSON.stringify(allowed, null, '\t')}\n`);
}

for (const file of new Set([...Object.keys(counted), ...Object.keys(allowed)]))
	for (const rule of RATCHETS) {
		const found = counted[file]?.[rule] ?? [];
		const allowance = allowed[file]?.[rule] ?? 0;
		if (found.length > allowance)
			for (const { line, text } of found)
				hits.push(`${file}:${line}  ${rule}  ${text}  (allowed ${allowance} in this file)`);
		else if (found.length < allowance)
			hits.push(
				`${file}  ${rule}  ${found.length} left of ${allowance} allowed: run \`bun scripts/lint-style.ts --ratchet\``
			);
	}

if (hits.length > 0) {
	console.error(hits.join('\n'));
	console.error(`\n${hits.length} style problem${hits.length === 1 ? '' : 's'}`);
	process.exit(1);
}
