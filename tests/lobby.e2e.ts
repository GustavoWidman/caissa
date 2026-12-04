import { expect, test, type Browser, type Page } from '@playwright/test';

/** A second person on their own device: a fresh browser context with this project's device. */
async function person(browser: Browser, name: string): Promise<Page> {
	const { defaultBrowserType: _, ...use } = test.info().project.use as Record<string, unknown>;
	const context = await browser.newContext(use);
	// Counts the screen transitions the page starts, by the motion it names for each.
	await context.addInitScript(() => {
		const start = document.startViewTransition?.bind(document);
		if (!start) return;
		(window as unknown as { motions: string[] }).motions = [];
		document.startViewTransition = ((update: () => void) => {
			const transition = start(update);
			(window as unknown as { motions: string[] }).motions.push(
				document.documentElement.dataset.navigation ?? ''
			);
			return transition;
		}) as typeof document.startViewTransition;
	});
	const page = await context.newPage();
	await page.goto('/more/profile');
	const input = page.getByLabel('Your name');
	await input.fill(name);
	await input.press('Tab');
	await expect(input).toHaveValue(name);
	return page;
}

/** The link the host would send, read from the host's own store of rooms. */
async function inviteOf(page: Page): Promise<string> {
	const room = new URL(page.url()).pathname.split('/').at(-1)!;
	const key = await page.evaluate(
		(room) =>
			new Promise<string>((resolve, reject) => {
				const open = indexedDB.open('caissa');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const get = open.result.transaction('rooms').objectStore('rooms').get(room);
					get.onsuccess = () => resolve(get.result.key);
					get.onerror = () => reject(get.error);
				};
			}),
		room
	);
	return `/p/${room}#${key}`;
}

test.use({ serviceWorkers: 'block' });

test('the lobby fits the screen, names itself once and puts the link under its sentence', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
	await page.goto('/friend');
	const sentence = page.getByText('Send your friend the link below.');
	await expect(sentence).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
	await expect(
		page.getByText('Play a friend', { exact: true }).filter({ visible: true })
	).toHaveCount(1);
	await expect(page.getByText('Not ready')).toHaveCount(0);

	const copy = page.getByRole('button', { name: 'Copy', exact: true });
	const [said, button] = [(await sentence.boundingBox())!, (await copy.boundingBox())!];
	expect(button.y - (said.y + said.height)).toBeLessThan(24);

	await copy.click();
	const copied = page.getByRole('button', { name: 'Copied', exact: true });
	await expect(copied).toBeVisible();
	expect((await copied.boundingBox())!.width).toBeCloseTo(button.width, 0);
});

test('on a wider screen the lobby has a heading and Back, like every pushed screen', async ({
	page,
	isMobile
}) => {
	test.skip(isMobile, 'a phone has the nav bar');
	await page.goto('/friend');
	await expect(page.getByRole('heading', { level: 1, name: 'Play a friend' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
});

test('the lobby steps into the game once both friends are ready', async ({ browser }) => {
	test.setTimeout(60_000);
	const ana = await person(browser, 'Ana');
	const bo = await person(browser, 'Bo');
	await ana.goto('/friend');
	await expect(ana.getByText('Send your friend the link below.')).toBeVisible();
	await bo.goto(await inviteOf(ana));
	await expect(ana.getByRole('heading', { name: 'Game with Bo' })).toBeVisible();
	await expect(ana.getByText('Both agree')).toBeVisible();

	for (const page of [ana, bo])
		await page.evaluate(() => ((window as unknown as { motions: string[] }).motions = []));
	await ana.getByRole('button', { name: 'Ready' }).click();
	await bo.getByRole('button', { name: 'Ready' }).click();
	for (const page of [ana, bo]) {
		await expect(page.locator('cg-board')).toBeVisible();
		const motions = await page.evaluate(() => (window as unknown as { motions: string[] }).motions);
		expect(motions).toEqual([page.viewportSize()!.width < 760 ? 'slide' : 'shift']);
	}
});
