/**
 * A record's blob on the server: `nonce ‖ AES-GCM(data key, nonce, padded JSON)`. The JSON is
 * `{"v": <schema>, "kind": <kind>, "record": <record>}`, padded with spaces to a multiple of
 * 512 bytes, so the server learns a record's size only to the nearest 512 bytes. The
 * associated data is the record's name and the `rev` the write creates, so the server can
 * neither move a blob to another name nor pass an old version off as a newer one.
 */
import { fromUtf8, randomBytes, utf8 } from '#lib/online/bytes.ts';
import type { RecordKey, SyncRecord } from '#lib/store/index.ts';
import { parseSettingsRecord, parseStoredGame, parseStoredPuzzle } from '#lib/store/parse.ts';
import { recordKey } from '#lib/store/records.ts';
import { nameOf, type RecordName, type SyncKeys } from './keys.ts';

/** The newest record schema this build reads and writes. */
export const SCHEMA = 1;

const NONCE_BYTES = 12;
const PAD_BYTES = 512;
const SPACE = 0x20;

/** What a blob holds, as far as this build can tell. */
export type Opened =
	| { readonly kind: 'record'; readonly key: RecordKey; readonly record: SyncRecord }
	/** It failed to decrypt, or holds something this build cannot read at its schema. */
	| { readonly kind: 'unreadable' }
	/** A newer build wrote it. */
	| { readonly kind: 'newer' };

const additionalData = (name: RecordName, rev: number) => utf8.encode(`${name} ${rev}`);

function keyOf(record: SyncRecord): RecordKey {
	if (record.kind === 'settings') return recordKey({ kind: 'settings' });
	if (record.kind === 'game') return recordKey({ kind: 'game', id: record.value.id });
	const value = record.value;
	return recordKey({ kind: 'puzzle', id: value.deleted ? value.id : value.puzzle.id });
}

/** Seals `record` as the version `rev` of the record named `name`. */
export async function seal(
	keys: SyncKeys,
	name: RecordName,
	rev: number,
	record: SyncRecord,
	schema = SCHEMA
): Promise<Uint8Array<ArrayBuffer>> {
	const json = utf8.encode(JSON.stringify({ v: schema, kind: record.kind, record: record.value }));
	const padded = new Uint8Array(Math.ceil(json.length / PAD_BYTES) * PAD_BYTES).fill(SPACE);
	padded.set(json);
	const nonce = randomBytes(NONCE_BYTES);
	const sealed = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv: nonce, additionalData: additionalData(name, rev) },
		keys.data,
		padded
	);
	const blob = new Uint8Array(NONCE_BYTES + sealed.byteLength);
	blob.set(nonce);
	blob.set(new Uint8Array(sealed), NONCE_BYTES);
	return blob;
}

/**
 * Opens the version `rev` of the record named `name`. The blob must have been sealed for that
 * name and that `rev`, and the record inside must be the one the name stands for.
 */
export async function open(
	keys: SyncKeys,
	name: RecordName,
	rev: number,
	blob: Uint8Array<ArrayBuffer>,
	schema = SCHEMA
): Promise<Opened> {
	let parsed: { v?: unknown; kind?: unknown; record?: unknown };
	try {
		const plain = await crypto.subtle.decrypt(
			{
				name: 'AES-GCM',
				iv: blob.subarray(0, NONCE_BYTES),
				additionalData: additionalData(name, rev)
			},
			keys.data,
			blob.subarray(NONCE_BYTES)
		);
		parsed = JSON.parse(fromUtf8.decode(plain)) as typeof parsed;
	} catch {
		return { kind: 'unreadable' };
	}
	if (typeof parsed.v !== 'number' || !Number.isInteger(parsed.v)) return { kind: 'unreadable' };
	if (parsed.v > schema) return { kind: 'newer' };
	let record: SyncRecord;
	try {
		record = parseRecord(parsed.kind, parsed.record);
	} catch {
		return { kind: 'unreadable' };
	}
	const key = keyOf(record);
	if ((await nameOf(keys, key)) !== name) return { kind: 'unreadable' };
	return { kind: 'record', key, record };
}

function parseRecord(kind: unknown, value: unknown): SyncRecord {
	if (kind === 'game') return { kind, value: parseStoredGame(value, 'record') };
	if (kind === 'puzzle') return { kind, value: parseStoredPuzzle(value, 'record') };
	if (kind === 'settings') return { kind, value: parseSettingsRecord(value, 'record') };
	throw new Error('not a kind of record');
}
