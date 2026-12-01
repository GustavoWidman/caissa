/**
 * Renders the app icons in static/icons/ from the SVG mark below with Playwright's Chromium.
 * Rerun after changing the mark: `bun scripts/icons.ts`.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const OUT = resolve(import.meta.dirname, '../static/icons');
const BACKGROUND = '#262421';

/** The mark, drawn in a 100 by 100 box: a pawn. */
const MARK = `
	<g fill="#ebe6da">
		<circle cx="50" cy="27" r="13" />
		<path d="M41 42 h18 l8 34 h-34 z" />
		<rect x="27" y="74" width="46" height="10" rx="3" />
	</g>`;

interface Icon {
	readonly file: string;
	readonly size: number;
	/** The mark's share of the icon's width. */
	readonly scale: number;
	/** Corner radius as a share of the width; 0 is full bleed, for platforms that mask it. */
	readonly radius: number;
}

const ICONS: readonly Icon[] = [
	{ file: 'icon-192.png', size: 192, scale: 0.7, radius: 0.2 },
	{ file: 'icon-512.png', size: 512, scale: 0.7, radius: 0.2 },
	// Maskable icons may be cropped to a circle 80% wide, so the mark stays well inside it.
	{ file: 'maskable-512.png', size: 512, scale: 0.55, radius: 0 },
	{ file: 'apple-touch-icon.png', size: 180, scale: 0.7, radius: 0 }
];

function svg({ size, scale, radius }: Icon): string {
	const offset = (100 - 100 * scale) / 2;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
		<rect width="100" height="100" rx="${radius * 100}" fill="${BACKGROUND}" />
		<g transform="translate(${offset} ${offset}) scale(${scale})">${MARK}</g>
	</svg>`;
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const icon of ICONS) {
	await page.setViewportSize({ width: icon.size, height: icon.size });
	await page.setContent(`<body style="margin:0">${svg(icon)}</body>`);
	await page.locator('svg').screenshot({ path: join(OUT, icon.file), omitBackground: true });
}
await browser.close();
