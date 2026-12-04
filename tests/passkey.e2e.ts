import { expect, test, type Page } from '@playwright/test';
import { open } from './app.ts';

test.skip(
	({ browserName }) => browserName !== 'chromium',
	'Chromium alone has a virtual authenticator'
);

/**
 * A platform authenticator that never asks, as a phone's password manager: with PRF, as Apple
 * Passwords, or without it, as Bitwarden on iPhone. Returns how many passkeys it holds.
 */
async function authenticator(page: Page, prf: boolean): Promise<() => Promise<number>> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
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
	return async () =>
		(await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length;
}

const status = (page: Page) => page.getByRole('main').getByRole('status');

/** Turns sync on, and returns the account's sync key. */
async function turnOn(page: Page): Promise<string> {
	await open(page, 'account');
	await page.getByRole('button', { name: 'Turn on' }).click();
	await expect(status(page)).toHaveText(/^Synced /);
	await page.getByRole('link', { name: 'Link another device' }).click();
	const key = (await page.getByTestId('sync-key').textContent())!.trim();
	await open(page, 'account');
	return key;
}

const addPasskey = (page: Page) => page.getByRole('button', { name: 'Add', exact: true }).click();

/** Agrees, or declines, to let the server keep the key for a passkey without PRF. */
async function answer(page: Page, agrees: boolean) {
	const dialog = page.getByRole('dialog', { name: 'Let the server keep your key?' });
	await expect(dialog).toContainText('could then read your synced games');
	await dialog.getByRole('button', { name: agrees ? 'Let the server keep it' : 'Cancel' }).click();
}

async function signOut(page: Page) {
	await page.getByRole('button', { name: 'Sign out' }).click();
	await page
		.getByRole('dialog', { name: 'Sign out?' })
		.getByRole('button', { name: 'Sign out' })
		.click();
	await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible();
}

async function usePasskey(page: Page) {
	await open(page, 'account');
	await page.getByRole('link', { name: /^Link this device/ }).click();
	await page.getByRole('button', { name: 'Use a passkey' }).click();
}

/** Signs in with the passkey, and checks it linked the account of `key`. */
async function signsBackIn(page: Page, key: string) {
	await usePasskey(page);
	await expect(page).toHaveURL(/\/account$/);
	await expect(status(page)).toHaveText(/^Synced /);
	await page.getByRole('link', { name: 'Link another device' }).click();
	await expect(page.getByTestId('sync-key')).toHaveText(key);
}

const NO_ACCOUNT =
	'No account on this server goes with that passkey. Scan a code from a signed-in device instead.';

test('a passkey with PRF signs a device back in end to end, without asking', async ({ page }) => {
	await authenticator(page, true);
	const key = await turnOn(page);

	await addPasskey(page);
	await expect(page.getByText('Passkey added.', { exact: true })).toBeVisible();
	await expect(page.getByText('End-to-end passkey')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await signOut(page);
	await signsBackIn(page, key);
});

test('a passkey without PRF lets the server keep the key once the player agrees', async ({
	page
}) => {
	await authenticator(page, false);
	const key = await turnOn(page);

	await addPasskey(page);
	await answer(page, true);
	await expect(page.getByText('Passkey added. The server keeps your key for it.')).toBeVisible();
	await expect(page.getByText('Server-held passkey')).toBeVisible();

	await signOut(page);
	await signsBackIn(page, key);
});

test('declining to let the server keep the key leaves no passkey anywhere', async ({ page }) => {
	const held = await authenticator(page, false);
	await turnOn(page);

	await addPasskey(page);
	await expect.poll(held).toBe(1);
	await answer(page, false);
	await expect(
		page.getByText(
			'No passkey added. To link a new device, scan the code under Link another device.'
		)
	).toBeVisible();
	await expect(page.getByText('Server-held passkey')).toHaveCount(0);
	// The browser told the password manager to drop it.
	await expect.poll(held).toBe(0);
});

test('a stray Enter does not let the server keep the key', async ({ page }) => {
	await authenticator(page, false);
	await turnOn(page);

	await addPasskey(page);
	await expect(page.getByRole('dialog', { name: 'Let the server keep your key?' })).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(
		page.getByText(
			'No passkey added. To link a new device, scan the code under Link another device.'
		)
	).toBeVisible();
	await expect(page.getByText('Server-held passkey')).toHaveCount(0);
});

test('a deleted server-held passkey links no device', async ({ page }) => {
	await authenticator(page, false);
	await turnOn(page);
	await addPasskey(page);
	await answer(page, true);
	await expect(page.getByText('Server-held passkey')).toBeVisible();

	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Delete this passkey?' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expect(page.getByText('Passkey deleted.', { exact: false })).toBeVisible();
	await expect(page.getByText('Server-held passkey')).toHaveCount(0);

	await signOut(page);
	await usePasskey(page);
	await expect(page.getByRole('alert')).toHaveText(NO_ACCOUNT);
});

test('a deleted account takes its server-held passkey with it', async ({ page }) => {
	await authenticator(page, false);
	await turnOn(page);
	await addPasskey(page);
	await answer(page, true);
	await expect(page.getByText('Server-held passkey')).toBeVisible();

	await page.getByRole('button', { name: 'Delete account' }).click();
	await page
		.getByRole('dialog', { name: 'Delete the account?' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible();

	await usePasskey(page);
	await expect(page.getByRole('alert')).toHaveText(NO_ACCOUNT);
});
