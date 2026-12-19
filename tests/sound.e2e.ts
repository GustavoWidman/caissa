import { expect, test, type Page } from '@playwright/test';
import { drag, startLocalGame } from './app.ts';

/** A sound the app played, as its loudest sample and its first channel's samples summed. */
interface Heard {
	readonly peak: number;
	readonly print: number;
}

declare global {
	interface Window {
		heard: Heard[];
	}
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		window.heard = [];
		const start = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...args) {
			const buffer = this.buffer;
			// Sounds rendered offline are not heard, nor the one-sample silence that unlocks an output.
			if (buffer && buffer.length > 1 && this.context instanceof AudioContext) {
				let peak = 0;
				let print = 0;
				for (let c = 0; c < buffer.numberOfChannels; c++)
					for (const x of buffer.getChannelData(c)) peak = Math.max(peak, Math.abs(x));
				for (const x of buffer.getChannelData(0)) print += x;
				window.heard.push({ peak, print });
			}
			return start.apply(this, args);
		};
	});
});

const heard = (page: Page) => page.evaluate(() => window.heard);

/** Waits for one more sound than `before`, and returns it. */
async function next(page: Page, before: number): Promise<Heard> {
	await expect.poll(async () => (await heard(page)).length).toBe(before + 1);
	return (await heard(page))[before]!;
}

/** Heard, and not clipped. */
function audible({ peak }: Heard) {
	expect(peak).toBeGreaterThan(0.1);
	expect(peak).toBeLessThan(1);
}

test('a game sounds its start and every move', async ({ page }) => {
	await startLocalGame(page);
	await expect.poll(async () => (await heard(page)).length).toBeGreaterThan(0);
	for (const uci of ['e2e4', 'd7d5', 'e4d5']) {
		const before = (await heard(page)).length;
		await drag(page, uci);
		audible(await next(page, before));
	}
});
