import type {
	GameConflict,
	Incoming,
	LocalRecord,
	Reconciled,
	RecordSync,
	SettingsRecord,
	SyncRecord
} from '#lib/store/index.ts';
import { same } from '#lib/store/records.ts';
import { merge } from './merge.ts';

/**
 * Weighs the account's version of a record against this device's, as step 2 of a sync in
 * docs/sync.md says. A `rev` no newer than one already seen changes nothing. A record this
 * device has not changed since it last synced takes the account's version. A changed one
 * merges, and stays pending unless the merge gives the account's version back. A game that
 * does not merge keeps this device's version beside a conflict.
 */
export function reconcile(local: LocalRecord, incoming: Incoming): Reconciled | undefined {
	const { record: mine, state } = local;
	const { rev, record: remote } = incoming;
	if (state && state.rev !== null && rev <= state.rev) return undefined;
	const clear = remote.kind === 'game' ? { conflict: null } : {};

	if (!mine || !pendingOf(state) || localDeletion(mine, state)) {
		return { rev, pending: false, ...(same(mine, remote) ? {} : { write: remote }), ...clear };
	}

	const merged = mergeOf(mine, remote, local.base);
	if (merged.kind === 'conflict') return { rev, pending: true, conflict: merged.conflict(rev) };
	const record = merged.record;
	const value = (r: SyncRecord) => (r.kind === 'settings' ? r.value.settings : r.value);
	return {
		rev,
		pending: !same(value(record), value(remote)),
		...(same(record, mine) ? {} : { write: record }),
		...clear
	};
}

const pendingOf = (state: RecordSync | undefined) =>
	state !== undefined && state.change > state.pushed;

/**
 * A deletion made before the account held the record. It stays on this device: a device that
 * erased data before it ever linked has nothing to delete on the account.
 */
const localDeletion = (mine: SyncRecord, state: RecordSync | undefined) =>
	mine.kind !== 'settings' && mine.value.deleted && (state?.rev ?? null) === null;

type Merged =
	| { readonly kind: 'merged'; readonly record: SyncRecord }
	| { readonly kind: 'conflict'; readonly conflict: (rev: number) => GameConflict };

function mergeOf(mine: SyncRecord, remote: SyncRecord, base: SettingsRecord | null): Merged {
	if (mine.kind === 'game' && remote.kind === 'game') {
		const local = mine.value;
		const theirs = remote.value;
		const result = merge.game(local, theirs);
		if (result.kind === 'merged')
			return { kind: 'merged', record: { kind: 'game', value: result.game } };
		if (local.deleted || theirs.deleted) throw new Error('a deletion always merges');
		return {
			kind: 'conflict',
			conflict: (rev) => ({ id: local.id, local, remote: theirs, rev })
		};
	}
	if (mine.kind === 'puzzle' && remote.kind === 'puzzle')
		return {
			kind: 'merged',
			record: { kind: 'puzzle', value: merge.puzzle(mine.value, remote.value) }
		};
	if (mine.kind === 'settings' && remote.kind === 'settings')
		return {
			kind: 'merged',
			record: { kind: 'settings', value: merge.settings(base, mine.value, remote.value) }
		};
	throw new Error('one key names one kind of record');
}
