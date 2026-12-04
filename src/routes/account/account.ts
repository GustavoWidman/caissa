import { SyncError, type ListedPasskey, type SignupMode } from '#lib/sync/client.ts';
import type { Added } from '#lib/sync/passkey.ts';
import type { AccountState, Problem } from '#lib/sync/session.svelte.ts';

/** What More › Account shows. */
export type AccountView =
	| { readonly kind: 'hidden' }
	| { readonly kind: 'signed-out'; readonly invite: boolean }
	| {
			readonly kind: 'linked';
			/** How syncing goes, in a few words. */
			readonly status: string;
			/** Space the account takes on the server, once a sync has said. */
			readonly storage: { readonly text: string; readonly used: number } | null;
			readonly setAside: string | null;
			/** How many games went two ways, when any did. */
			readonly conflicts: string | null;
			/** What the player has to act on before sync goes on. */
			readonly notice: 'restore' | 'full' | null;
			/** Whether creating the account again takes an invite. */
			readonly invite: boolean;
			/** What signing out leaves unsynced, when anything. */
			readonly unsynced: string | null;
	  };

export interface AccountInput {
	readonly mode: SignupMode | 'off' | null;
	readonly account: AccountState;
	readonly syncing: boolean;
	readonly problem: Problem | null;
	readonly now: number;
}

/**
 * A device with an account always shows it, so that it can sign out even with the server out
 * of reach. A device without one shows the section only when the server answers that it syncs.
 */
export function accountView({ mode, account, syncing, problem, now }: AccountInput): AccountView {
	if (account.kind === 'loading') return { kind: 'hidden' };
	if (account.kind === 'signed-out')
		return mode === 'invite' || mode === 'open'
			? { kind: 'signed-out', invite: mode === 'invite' }
			: { kind: 'hidden' };
	const waiting = account.pending ? `, ${counted(account.pending, 'change')} waiting` : '';
	return {
		kind: 'linked',
		status: syncing
			? 'Syncing'
			: problem
				? problemText(problem, waiting)
				: account.synced
					? `Synced ${ago(account.synced.at, now)}`
					: 'Not synced yet',
		storage: account.synced && {
			text: `${size(account.synced.bytes)} of ${size(account.synced.maxBytes)}`,
			used: Math.min(1, account.synced.bytes / account.synced.maxBytes)
		},
		setAside: account.setAside
			? `${counted(account.setAside, 'change')} from a newer version of caissa`
			: null,
		conflicts: account.conflicts.length
			? `${counted(account.conflicts.length, 'game')} ${account.conflicts.length === 1 ? 'differs' : 'differ'} between devices`
			: null,
		notice: problem === 'unauthorized' ? 'restore' : problem === 'account_full' ? 'full' : null,
		invite: mode === 'invite',
		unsynced: account.pending
			? `${counted(account.pending, 'change')} made here ${account.pending === 1 ? 'has' : 'have'} not synced yet.`
			: null
	};
}

function problemText(problem: Problem, waiting: string): string {
	switch (problem) {
		case 'network':
			return `Offline${waiting}`;
		case 'unauthorized':
			return 'The server has no account for this device';
		case 'account_full':
			return 'Sync storage is full';
		case 'off':
			return 'This server no longer syncs';
		default:
			return `Sync failed, trying again soon${waiting}`;
	}
}

/** What went wrong when the player turned sync on, linked, restored or deleted. */
export function errorText(error: unknown): string {
	const code = error instanceof SyncError ? error.code : null;
	switch (code) {
		case 'invite_required':
			return 'This server needs an invite code.';
		case 'invite_invalid':
			return 'That invite code is used up, expired or mistyped.';
		case 'too_many_accounts':
			return 'Too many new accounts from this network. Try again in an hour.';
		case 'unauthorized':
			return 'No account on this server has that key.';
		case 'too_many_passkeys':
			return 'This account has as many passkeys as it can hold.';
		case 'passkey_refused':
			return 'The server could not verify that passkey. Add it again.';
		case 'network':
			return 'Could not reach the server.';
		case 'off':
			return 'This server does not sync.';
		default:
			return 'Something went wrong. Try again.';
	}
}

const LINK_INSTEAD = 'To link a new device, scan the code under Link another device.';

/** What adding a passkey came to: a note, a problem, or nothing when the player cancelled. */
export function addedText(
	added: Added
): { readonly note: string } | { readonly error: string } | null {
	switch (added) {
		case 'added':
			return { note: 'Passkey added.' };
		case 'held':
			return { note: 'Passkey added. The server keeps your key for it.' };
		case 'declined':
			return { note: `No passkey added. ${LINK_INSTEAD}` };
		case 'unsupported':
			return {
				error: `Your password manager cannot keep your key end to end, and this server does not keep keys for passkeys. ${LINK_INSTEAD}`
			};
		case 'cancelled':
			return null;
	}
}

const DAY = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

/** A passkey as More › Account lists it, saying who can unwrap the key it carries. */
export function passkeyText(passkey: ListedPasskey): {
	readonly title: string;
	readonly subtitle: string;
} {
	const added = `Added ${DAY.format(passkey.created)}.`;
	return passkey.held
		? {
				title: 'Server-held passkey',
				subtitle: `${added} The server keeps your key, so it could read your games.`
			}
		: { title: 'End-to-end passkey', subtitle: `${added} Only your devices can read your games.` };
}

const counted = (n: number, noun: string) => (n === 1 ? `1 ${noun}` : `${n} ${noun}s`);

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

function ago(at: number, now: number): string {
	const seconds = Math.max(0, (now - at) / 1000);
	if (seconds < 60) return 'just now';
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return RELATIVE.format(-minutes, 'minute');
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return RELATIVE.format(-hours, 'hour');
	return RELATIVE.format(-Math.floor(hours / 24), 'day');
}

const KB = 1024;
const MB = 1024 * KB;

function size(bytes: number): string {
	if (bytes < MB) return `${Math.round(bytes / KB)} KB`;
	const mb = bytes / MB;
	return `${mb < 10 && !Number.isInteger(mb) ? mb.toFixed(1) : Math.round(mb)} MB`;
}
