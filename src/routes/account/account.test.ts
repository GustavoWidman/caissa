import { describe, expect, it } from 'vitest';
import { game } from '#lib/store/fixtures.ts';
import type { GameId } from '#lib/store/index.ts';
import { SyncError } from '#lib/sync/client.ts';
import type { AccountState } from '#lib/sync/session.svelte.ts';
import { accountView, addedText, errorText, passkeyText, type AccountInput } from './account.ts';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

const linked = (fields: Partial<Extract<AccountState, { kind: 'linked' }>> = {}): AccountState => ({
	kind: 'linked',
	key: 'k',
	synced: { at: NOW - 5 * MINUTE, bytes: 3 * 1024 * 1024, maxBytes: 64 * 1024 * 1024 },
	pending: 0,
	setAside: 0,
	conflicts: [],
	...fields
});

const view = (input: Partial<AccountInput>) =>
	accountView({
		mode: 'open',
		account: linked(),
		syncing: false,
		problem: null,
		now: NOW,
		...input
	});

describe('the account section', () => {
	it('shows nothing until the device has read its account', () => {
		expect(view({ account: { kind: 'loading' } })).toEqual({ kind: 'hidden' });
	});

	it('shows nothing to a signed-out device when the server does not sync, or has not answered', () => {
		expect(view({ mode: 'off', account: { kind: 'signed-out' } })).toEqual({ kind: 'hidden' });
		expect(view({ mode: null, account: { kind: 'signed-out' } })).toEqual({ kind: 'hidden' });
	});

	it('offers to turn sync on, with an invite code where the server needs one', () => {
		expect(view({ mode: 'open', account: { kind: 'signed-out' } })).toEqual({
			kind: 'signed-out',
			invite: false
		});
		expect(view({ mode: 'invite', account: { kind: 'signed-out' } })).toEqual({
			kind: 'signed-out',
			invite: true
		});
	});

	it('shows a synced account with when it last synced and the space it takes', () => {
		expect(view({})).toEqual({
			kind: 'linked',
			status: 'Synced 5 minutes ago',
			storage: { text: '3 MB of 64 MB', used: 3 / 64 },
			setAside: null,
			conflicts: null,
			notice: null,
			invite: false,
			unsynced: null
		});
	});

	it('keeps showing a linked account when the server is out of reach', () => {
		const shown = view({ mode: null, problem: 'network', account: linked({ pending: 3 }) });
		expect(shown).toMatchObject({ kind: 'linked', status: 'Offline, 3 changes waiting' });
	});

	it('says when it syncs, has not synced yet, or synced a while ago', () => {
		expect(view({ syncing: true, problem: 'network' })).toMatchObject({ status: 'Syncing' });
		expect(view({ account: linked({ synced: null }) })).toMatchObject({
			status: 'Not synced yet',
			storage: null
		});
		const at = (ago: number) => linked({ synced: { at: NOW - ago, bytes: 0, maxBytes: 1 } });
		expect(view({ account: at(20_000) })).toMatchObject({ status: 'Synced just now' });
		expect(view({ account: at(3 * 60 * MINUTE) })).toMatchObject({ status: 'Synced 3 hours ago' });
		expect(view({ account: at(30 * 60 * MINUTE) })).toMatchObject({ status: 'Synced yesterday' });
	});

	it('offers to restore an account the server lost, with an invite in invite mode', () => {
		expect(view({ problem: 'unauthorized' })).toMatchObject({
			status: 'The server has no account for this device',
			notice: 'restore',
			invite: false
		});
		expect(view({ mode: 'invite', problem: 'unauthorized' })).toMatchObject({
			notice: 'restore',
			invite: true
		});
	});

	it('says when sync storage is full', () => {
		expect(view({ problem: 'account_full' })).toMatchObject({
			status: 'Sync storage is full',
			notice: 'full'
		});
	});

	it('says a failed sync tries again, and what waits meanwhile', () => {
		expect(view({ problem: 'internal', account: linked({ pending: 1 }) })).toMatchObject({
			status: 'Sync failed, trying again soon, 1 change waiting',
			notice: null
		});
		expect(view({ problem: 'off' })).toMatchObject({ status: 'This server no longer syncs' });
	});

	it('counts the changes set aside for a newer version', () => {
		expect(view({ account: linked({ setAside: 2 }) })).toMatchObject({
			setAside: '2 changes from a newer version of caissa'
		});
	});

	it('counts the games that went two ways', () => {
		const conflict = (id: string) => ({
			id: id as GameId,
			local: game({ id }),
			remote: game({ id }),
			rev: 1
		});
		expect(view({ account: linked({ conflicts: [conflict('a')] }) })).toMatchObject({
			conflicts: '1 game differs between devices'
		});
		expect(view({ account: linked({ conflicts: [conflict('a'), conflict('b')] }) })).toMatchObject({
			conflicts: '2 games differ between devices'
		});
	});

	it('warns that signing out leaves unsynced changes behind', () => {
		expect(view({ account: linked({ pending: 1 }) })).toMatchObject({
			unsynced: '1 change made here has not synced yet.'
		});
		expect(view({ account: linked({ pending: 4 }) })).toMatchObject({
			unsynced: '4 changes made here have not synced yet.'
		});
	});

	it('shows small accounts in KB', () => {
		const small = linked({ synced: { at: NOW, bytes: 1536, maxBytes: 64 * 1024 * 1024 } });
		expect(view({ account: small })).toMatchObject({ storage: { text: '2 KB of 64 MB' } });
	});
});

describe('an error turning sync on or linking', () => {
	it('names the invite, the network and an unknown key', () => {
		expect(errorText(new SyncError('invite_invalid'))).toBe(
			'That invite code is used up, expired or mistyped.'
		);
		expect(errorText(new SyncError('network'))).toBe('Could not reach the server.');
		expect(errorText(new SyncError('unauthorized'))).toBe(
			'No account on this server has that key.'
		);
		expect(errorText(new Error('boom'))).toBe('Something went wrong. Try again.');
	});
});

describe('a passkey', () => {
	it('says how adding it went, and what to do when it stored nothing', () => {
		expect(addedText('added')).toEqual({ note: 'Passkey added.' });
		expect(addedText('held')).toEqual({
			note: 'Passkey added. The server keeps your key for it.'
		});
		expect(addedText('declined')).toEqual({
			note: 'No passkey added. To link a new device, scan the code under Link another device.'
		});
		const unsupported = addedText('unsupported');
		expect(unsupported).toHaveProperty('error');
		expect(JSON.stringify(unsupported)).not.toMatch(/do not work/);
		expect(addedText('cancelled')).toBeNull();
		expect(errorText(new SyncError('passkey_refused'))).toBe(
			'The server could not verify that passkey. Add it again.'
		);
	});

	it('is listed as end to end or as held by the server, with when it was added', () => {
		const created = Date.UTC(2026, 11, 4, 12);
		expect(passkeyText({ hash: 'h', held: false, created })).toEqual({
			title: 'End-to-end passkey',
			subtitle: 'Added Dec 4, 2026. Only your devices can read your games.'
		});
		expect(passkeyText({ hash: 'h', held: true, created })).toEqual({
			title: 'Server-held passkey',
			subtitle: 'Added Dec 4, 2026. The server keeps your key, so it could read your games.'
		});
	});
});
