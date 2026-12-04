import { expect, test, type Page } from '@playwright/test';

/** The smallest square a finger can be sure to hit, in CSS pixels. */
const TARGET = 44;

/**
 * Every visible control on the screen whose tap area is under TARGET across or down, by name
 * and size. The tap area is where a tap lands on the control, on what it is drawn with or on
 * its label, so a small control may draw a larger hit area around itself, and a link may
 * stretch over its whole row.
 */
async function smallTargets(page: Page): Promise<string[]> {
	const controls = page.locator(
		':is(a[href], button, input, select, textarea, summary, [role="button"], [role="radio"], [role="switch"]):visible'
	);
	const small: string[] = [];
	for (const control of await controls.all()) {
		const miss = await control.evaluate((el, target) => {
			const box = el.getBoundingClientRect();
			if (box.width === 0 || box.height === 0) return null;
			if (getComputedStyle(el).visibility === 'hidden' || el.closest('[inert]')) return null;
			// Under an open modal only the modal's controls can be reached.
			const modal = document.querySelector('dialog:modal');
			if (modal && !modal.contains(el)) return null;
			// A control drawn at TARGET or more is its own tap area.
			if (box.width >= target && box.height >= target) return null;
			el.scrollIntoView({ block: 'center', inline: 'center' });
			const r = el.getBoundingClientRect();
			const labels = 'labels' in el ? [...((el as HTMLInputElement).labels ?? [])] : [];
			const hits = (x: number, y: number) => {
				const hit = document.elementFromPoint(x, y);
				return !!hit && (el.contains(hit) || labels.some((label) => label.contains(hit)));
			};
			// The box of every point, two pixels apart, around the control that a tap would land on it.
			const STEP = 2;
			let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
			for (let x = r.left - target; x <= r.right + target; x += STEP)
				for (let y = r.top - target; y <= r.bottom + target; y += STEP)
					if (hits(x, y)) {
						left = Math.min(left, x);
						right = Math.max(right, x);
						top = Math.min(top, y);
						bottom = Math.max(bottom, y);
					}
			if (right - left + STEP >= target && bottom - top + STEP >= target) return null;
			const name =
				el.getAttribute('aria-label') ??
				(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) ??
				el.tagName;
			return `${name || el.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`;
		}, TARGET);
		if (miss) small.push(miss);
	}
	return small;
}

test.describe('on a phone', () => {
	test.skip(({ isMobile }) => !isMobile, 'touch targets are for touch screens');
	test.use({ serviceWorkers: 'block' });

	const SCREENS = [
		'/',
		'/play',
		'/play?step=options',
		'/games',
		'/puzzles',
		'/more',
		'/more/profile',
		'/more/appearance',
		'/more/gameplay',
		'/more/assists',
		'/more/data',
		'/more/about',
		'/account',
		'/account/link',
		'/account/code'
	];

	test('every control of the list screens is at least 44 px to a finger', async ({ page }) => {
		test.setTimeout(120_000);
		await page.goto('/more/data');
		await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
		await expect(page.getByText('Imported 1 game.')).toBeVisible();
		const small: string[] = [];
		for (const screen of SCREENS) {
			await page.goto(screen);
			await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
			await page.waitForTimeout(300);
			small.push(...(await smallTargets(page)).map((target) => `${screen}: ${target}`));
		}
		expect(small).toEqual([]);
	});

	test('an empty Games list keeps its controls 44 px to a finger', async ({ page }) => {
		await page.goto('/games');
		await expect(page.getByRole('main').getByRole('link', { name: /Play a bot/ })).toBeVisible();
		expect(await smallTargets(page)).toEqual([]);
	});

	test('the friend lobby and its terms keep their controls 44 px to a finger', async ({ page }) => {
		await page.goto('/friend');
		await expect(page.getByRole('button', { name: 'Change terms' })).toBeVisible();
		expect(await smallTargets(page)).toEqual([]);
		await page.getByRole('button', { name: 'Change terms' }).click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.waitForTimeout(400);
		expect(await smallTargets(page)).toEqual([]);
	});
});
