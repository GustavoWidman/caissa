import { expect, test, type Page } from '@playwright/test';
import { open } from './app.ts';

test.use({ serviceWorkers: 'block', colorScheme: 'dark' });

/**
 * Picks a theme on the settings page and reads, in the first frame after, the colours of
 * controls that fade theirs on hover or selection, the page's and the browser bar's.
 */
function pick(page: Page, theme: string) {
	return page.evaluate(
		(theme) =>
			new Promise<{ controls: string[]; page: string; bar: string | null }>((done) => {
				const group = document.querySelector('[role="radiogroup"][aria-label="Theme"]')!;
				const radio = [...group.querySelectorAll('button')].find(
					(b) => b.textContent?.trim() === theme
				)!;
				radio.click();
				requestAnimationFrame(() =>
					done({
						controls: [...document.querySelectorAll('.segmented button, .choice')].flatMap((el) => {
							const style = getComputedStyle(el);
							return [style.color, style.backgroundColor];
						}),
						page: getComputedStyle(document.body).backgroundColor,
						bar: document.querySelector('meta[name="theme-color"]')!.getAttribute('content')
					})
				);
			}),
		theme
	);
}

const settled = (page: Page) =>
	page.evaluate(() =>
		[...document.querySelectorAll('.segmented button, .choice')].flatMap((el) => {
			const style = getComputedStyle(el);
			return [style.color, style.backgroundColor];
		})
	);

test('the whole page and the browser bar change theme in the same frame', async ({ page }) => {
	await open(page, 'appearance');
	await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
	for (const theme of ['Light', 'Dark', 'Light']) {
		const first = await pick(page, theme);
		await page.waitForTimeout(400);
		expect(first.controls, theme).toEqual(await settled(page));
		expect(first.bar).toBe(first.page);
	}
});

test('the browser bar follows the system while the theme does', async ({ page }) => {
	await open(page, 'appearance');
	await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
	const bar = () =>
		page.evaluate(() =>
			document.querySelector('meta[name="theme-color"]')!.getAttribute('content')
		);
	const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
	await pick(page, 'System');
	const dark = await background();
	await page.emulateMedia({ colorScheme: 'light' });
	await expect.poll(background).not.toBe(dark);
	await expect.poll(bar).toBe(await background());
});
