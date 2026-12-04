import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { open } from './app.ts';
import encodeQR from 'qr';
import { syncClient } from '#lib/sync/client.ts';
import { deriveKeys, syncLink } from '#lib/sync/keys.ts';

/** The build's files, and the chunk the QR decoder went into. */
const CLIENT = '.svelte-kit/output/client';
const manifest = JSON.parse(readFileSync(`${CLIENT}/.vite/manifest.json`, 'utf8')) as Record<
	string,
	{ file: string }
>;
const DECODER = `/${manifest['node_modules/qr/decode.js']!.file}`;

/** The account another device shows, and its code as Chromium's fake camera films it. */
const KEY = randomBytes(32).toString('base64url');
const CAMERA = join(tmpdir(), `caissa-camera-${process.pid}.y4m`);
writeFileSync(CAMERA, film(syncLink('http://localhost', KEY)));

/** A Y4M video of the code of `text`, black on white, 8 pixels a module, in a 640x480 frame. */
function film(text: string): Buffer {
	const grid = encodeQR(text, 'raw', { ecc: 'medium', border: 4 });
	const [width, height, scale] = [640, 480, 8];
	const luma = Buffer.alloc(width * height, 235);
	const left = (width - grid.length * scale) / 2;
	const top = (height - grid.length * scale) / 2;
	grid.forEach((row, y) =>
		row.forEach((dark, x) => {
			if (!dark) return;
			for (let dy = 0; dy < scale; dy++)
				luma.fill(
					16,
					(top + y * scale + dy) * width + left + x * scale,
					(top + y * scale + dy) * width + left + (x + 1) * scale
				);
		})
	);
	const chroma = Buffer.alloc((width / 2) * (height / 2) * 2, 128);
	const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, chroma]);
	return Buffer.concat([
		Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`),
		frame,
		frame
	]);
}

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium alone fakes a camera');
test.use({
	serviceWorkers: 'block',
	permissions: ['camera'],
	launchOptions: {
		args: [
			'--use-fake-device-for-media-stream',
			'--use-fake-ui-for-media-stream',
			`--use-file-for-fake-video-capture=${CAMERA}`
		]
	}
});

test('the QR decoder loads only once the player scans, and the code it reads links the device', async ({
	page,
	baseURL
}) => {
	await syncClient({ origin: baseURL!, credentials: await deriveKeys(KEY) }).createAccount();
	// As in Safari, which has no BarcodeDetector: the decoder has to read the frames.
	await page.addInitScript(() => delete (window as { BarcodeDetector?: unknown }).BarcodeDetector);
	const scripts = new Set<string>();
	page.on('request', (request) => {
		if (request.resourceType() === 'script') scripts.add(new URL(request.url()).pathname);
	});

	await open(page, 'account');
	await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	const settings = [...scripts];
	expect(settings).not.toContain(DECODER);
	/** The files' bytes, and their bytes gzipped. */
	const bytes = (files: string[]): [number, number] => {
		const bodies = files.map((f) => readFileSync(`${CLIENT}${f}`));
		const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);
		return [sum(bodies.map((b) => b.length)), sum(bodies.map((b) => gzipSync(b).length))];
	};
	const [raw, gzip] = bytes(settings);
	const [decoder, decoderGzip] = bytes([DECODER]);
	console.log(
		`Account loads ${settings.length} scripts, ${raw} bytes (${gzip} gzipped), without ` +
			`the decoder's ${decoder} bytes (${decoderGzip} gzipped).`
	);

	await page.getByRole('link', { name: /^Link this device/ }).click();
	await expect(page.getByRole('button', { name: 'Scan a code' })).toBeVisible();
	await page.waitForLoadState('networkidle');
	expect([...scripts]).not.toContain(DECODER);

	await page.getByRole('button', { name: 'Scan a code' }).click();
	await expect(page).toHaveURL(/\/account$/);
	expect([...scripts]).toContain(DECODER);
	await expect(page.getByRole('main').getByRole('status')).toHaveText(/^Synced /);
});
