import { expect, test, type Page } from '@playwright/test';
import {
	importGame,
	lift,
	moves,
	open,
	playQuietly,
	settled,
	startBotGame,
	swipe,
	type Screen
} from './app.ts';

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

	const LISTS: [Screen, Record<string, string>?][] = [
		['home'],
		['play'],
		['play', { step: 'options' }],
		['games'],
		['puzzles'],
		['more'],
		['profile'],
		['appearance'],
		['gameplay'],
		['assists'],
		['data'],
		['about'],
		['account'],
		['link'],
		['code']
	];

	test('every control of the list screens is at least 44 px to a finger', async ({ page }) => {
		test.setTimeout(120_000);
		await importGame(page);
		const small: string[] = [];
		for (const [name, query] of LISTS) {
			await open(page, name, query);
			const screen = query ? `${name}?${new URLSearchParams(query)}` : name;
			await settled(page);
			await page.waitForTimeout(300);
			small.push(...(await smallTargets(page)).map((target) => `${screen}: ${target}`));
		}
		expect(small).toEqual([]);
	});

	test('an empty Games list keeps its controls 44 px to a finger', async ({ page }) => {
		await open(page, 'games');
		await expect(page.getByRole('main').getByRole('link', { name: /Play a bot/ })).toBeVisible();
		expect(await smallTargets(page)).toEqual([]);
	});

	test('the friend lobby and its terms keep their controls 44 px to a finger', async ({ page }) => {
		await open(page, 'friend');
		await expect(page.getByRole('button', { name: 'Change terms' })).toBeVisible();
		expect(await smallTargets(page)).toEqual([]);
		await page.getByRole('button', { name: 'Change terms' }).click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.waitForTimeout(400);
		expect(await smallTargets(page)).toEqual([]);
	});

	test('every move of the move strip is 44 px across to a finger', async ({ page }) => {
		// Moves with no badge, the narrowest the strip draws, and no coach to stop the game.
		await startBotGame(page, 'Pip', { preset: 'Challenge' });
		await playQuietly(page, 3);
		const strip = page.locator('.move-list');
		// The strip has centred the last move, and holds still.
		await expect
			.poll(async () => {
				const before = await strip.evaluate((el) => el.scrollLeft);
				await page.waitForTimeout(300);
				return before === (await strip.evaluate((el) => el.scrollLeft)) && before > 0;
			})
			.toBe(true);
		// A finger scrolls the third move to the middle of the strip.
		const middle = await strip.boundingBox();
		const finger = { x: middle!.x + middle!.width / 2, y: middle!.y + middle!.height / 2 };
		await swipe(page, [finger, { x: finger.x + 1, y: finger.y }], { ms: 0, lift: false });
		await strip.evaluate((el) => {
			const move = el.querySelectorAll('button.move')[2]!.getBoundingClientRect();
			const box = el.getBoundingClientRect();
			const by = move.left + move.width / 2 - (box.left + box.width / 2);
			el.scrollTo({ left: el.scrollLeft + by, behavior: 'instant' });
		});
		await lift(page, finger);
		await page.waitForTimeout(300);
		// Taps along the strip's middle, 2 px apart: which move each one goes to.
		const STEP = 2;
		const box = (await strip.boundingBox())!;
		const y = box.y + box.height / 2;
		const hits: (string | null)[] = [];
		for (let x = box.x + box.width * 0.15; x < box.x + box.width * 0.85; x += STEP) {
			await page.touchscreen.tap(x, y);
			await page.waitForTimeout(20);
			hits.push(await strip.locator('button.move.current').getAttribute('data-ply'));
		}
		const across = new Map<string, number>();
		for (const ply of hits) if (ply) across.set(ply, (across.get(ply) ?? 0) + STEP);
		// The moves whose whole target the taps crossed, clear of either end.
		const whole = [...across].filter(([ply]) => ply !== hits[0] && ply !== hits.at(-1));
		expect(whole.length).toBeGreaterThanOrEqual(3);
		expect(whole.filter(([, width]) => width < TARGET - STEP)).toEqual([]);
	});
});
