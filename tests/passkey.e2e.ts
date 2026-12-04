import { expect, test, type Page } from '@playwright/test';
import { open } from './app.ts';

test.skip(
	({ browserName }) => browserName !== 'chromium',
	'Chromium alone has a virtual authenticator'
);

/** A platform authenticator with PRF, as a phone's password manager, that never asks. */
async function authenticator(page: Page, prf: boolean) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			hasPrf: prf,
			automaticPresenceSimulation: true
		}
	});
}

const status = (page: Page) => page.getByRole('main').getByRole('status');

test('a passkey added on a device signs it back in to the same account', async ({ page }) => {
	await authenticator(page, true);
	await open(page, 'account');
	await page.getByRole('button', { name: 'Turn on' }).click();
	await expect(status(page)).toHaveText(/^Synced /);
	await page.getByRole('link', { name: 'Link another device' }).click();
	const key = (await page.getByTestId('sync-key').textContent())!.trim();

	await open(page, 'account');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByText('Passkey added.')).toBeVisible();

	await page.getByRole('button', { name: 'Sign out' }).click();
	await page
		.getByRole('dialog', { name: 'Sign out?' })
		.getByRole('button', { name: 'Sign out' })
		.click();
	await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible();

	await page.getByRole('link', { name: /^Link this device/ }).click();
	await page.getByRole('button', { name: 'Use a passkey' }).click();
	await expect(page).toHaveURL(/\/account$/);
	await expect(status(page)).toHaveText(/^Synced /);
	await page.getByRole('link', { name: 'Link another device' }).click();
	await expect(page.getByTestId('sync-key')).toHaveText(key);
});

test('a password manager without PRF is told passkeys do not work', async ({ page }) => {
	await authenticator(page, false);
	await open(page, 'account');
	await page.getByRole('button', { name: 'Turn on' }).click();
	await expect(status(page)).toHaveText(/^Synced /);
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('alert')).toHaveText(
		'Passkeys do not work with this browser or password manager.'
	);
});
