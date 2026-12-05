import { expect, test, type Locator, type Page } from '@playwright/test';
import { clickTool, open } from './app.ts';

/**
 * An iPhone's on-screen keyboard, as an app on the home screen meets it. iOS leaves the layout
 * viewport alone and shrinks the visual viewport by the keyboard's height, so fixed boxes stay at
 * the layout viewport's foot, under the keyboard. WebKit here has no on-screen keyboard: this one
 * comes up as a text field takes focus and goes as it loses it, by shrinking what
 * `visualViewport.height` reports and firing the visual viewport's `resize`, as iOS does.
 */
function emulateKeyboard(height: number) {
	let up = false;
	const viewport = window.visualViewport!;
	const { get } = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height')!;
	Object.defineProperty(viewport, 'height', {
		configurable: true,
		get: () => get!.call(viewport) - (up ? height : 0)
	});
	const typed = (target: EventTarget | null) =>
		target instanceof HTMLTextAreaElement ||
		(target instanceof HTMLInputElement &&
			!['checkbox', 'radio', 'range', 'file', 'button', 'submit'].includes(target.type));
	const set = (next: boolean) => {
		if (next === up) return;
		up = next;
		viewport.dispatchEvent(new Event('resize'));
	};
	document.addEventListener('focusin', (event) => set(typed(event.target)));
	document.addEventListener('focusout', (event) => set(typed(event.relatedTarget)));
}

/** iPhone insets, as tests/safe-areas.e2e.ts sets them. */
const IPHONE = ':root:root { --safe-top: 47px !important; --safe-bottom: 34px !important; }';
const TOP = 47;
/** An iPhone 13's keyboard with its suggestion bar. */
const KEYBOARD = 336;

/** Whether `locator` lies whole between the status bar and the top of the keyboard. */
async function inSight(page: Page, locator: Locator, keyboard: number) {
	const box = (await locator.boundingBox())!;
	const { height } = page.viewportSize()!;
	return box.y >= TOP - 0.5 && box.y + box.height <= height - keyboard + 0.5;
}

test.describe('with the on-screen keyboard up', () => {
	test.skip(({ isMobile }) => !isMobile, 'the on-screen keyboard is a phone’s');
	test.use({ serviceWorkers: 'block' });

	test.beforeEach(async ({ page }) => {
		await page.addInitScript((css) => {
			const add = () => {
				const style = document.createElement('style');
				style.textContent = css;
				document.head.append(style);
			};
			if (document.head) add();
			else document.addEventListener('DOMContentLoaded', add);
		}, IPHONE);
		await page.addInitScript(emulateKeyboard, KEYBOARD);
	});

	for (const viewport of [
		{ width: 390, height: 844 },
		{ width: 375, height: 667 }
	])
		test(`at ${viewport.width}x${viewport.height}, a sheet keeps its field and its actions above the keyboard`, async ({
			page
		}) => {
			await page.setViewportSize(viewport);
			await open(page, 'analysis');
			await clickTool(page, 'Load');
			const sheet = page.getByRole('dialog', { name: 'Load a position' });
			const field = sheet.getByLabel('PGN or FEN');
			const load = sheet.getByRole('button', { name: 'Load', exact: true });
			const close = sheet.getByRole('button', { name: 'Close' });
			await field.fill('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *');

			await field.focus();
			for (const [name, locator] of [
				['the field', field],
				['Load', load],
				['Close', close]
			] as const)
				await expect
					.poll(() => inSight(page, locator, KEYBOARD), {
						message: `${name} shows over the keyboard`
					})
					.toBe(true);

			// The keyboard goes, and the sheet settles back on the screen's foot.
			await field.blur();
			await expect
				.poll(async () => {
					const box = (await sheet.boundingBox())!;
					return Math.round(box.y + box.height);
				})
				.toBe(viewport.height);

			await load.click();
			await expect(page.locator('dialog[open]')).toHaveCount(0);
		});
});
