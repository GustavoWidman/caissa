import { fromUtf8, randomBytes, toBase64Url, utf8 } from './bytes.ts';
import type { Cipher } from './crypto.ts';
import { Emitter } from './emitter.ts';
import type { Path, RelayFailure, RelayPath } from './path.ts';

/** What the UI shows about the connection. */
export type LinkState = 'connecting' | 'relayed' | 'direct' | 'reconnecting' | 'closed';

/** Negotiates a direct path, using the relay for its signalling. */
export interface DirectConnector {
	/**
	 * Tries for a direct path, if this side leads and none is open or being tried. `fresh` when
	 * the other side is a new run: an attempt that has not opened, made for a run that may be
	 * gone, is dropped first, and the waits after failures start over.
	 */
	start(fresh?: boolean): void;
	/** A signalling message from the other side. */
	signal(message: unknown): void;
	close(): void;
}

export interface DirectCallbacks {
	/** Sends a signalling message to the other side through the relay, encrypted. */
	sendSignal(message: unknown): void;
	/** A direct path opened; it reports its own closing to the link. */
	opened(path: Path): void;
}

export type ConnectDirect = (callbacks: DirectCallbacks) => DirectConnector;

export interface LinkOptions {
	readonly cipher: Cipher;
	readonly relay: RelayPath;
	readonly direct?: ConnectDirect;
	/** An unacknowledged message is sent again after this long. */
	readonly retransmitMs?: number;
	/**
	 * Frames this side sends per second on average, and in one burst: under the relay's limit
	 * for one socket, so that the relay never has to drop this side's frames.
	 */
	readonly ratePerSecond?: number;
	readonly burst?: number;
	/** This run's id, random. Fixed only in tests. */
	readonly instance?: string;
}

export interface LinkEvents {
	[event: string]: (...args: never[]) => void;
	/** A message from the other side, exactly once and in the order it was sent. */
	message: (body: unknown) => void;
	state: (state: LinkState) => void;
	peer: (present: boolean) => void;
	/**
	 * The first frame from a run of the other side's app that has heard this run: the first
	 * contact, or a peer that reloaded, or this side being new to the peer. Messages sent
	 * before may be lost, so the game should compare notes.
	 */
	session: (info: { readonly restarted: boolean }) => void;
	failed: (failure: RelayFailure) => void;
}

/** A fresh run id: 96 random bits. */
export function newInstance(): string {
	return toBase64Url(randomBytes(12));
}

/**
 * The frame inside the encryption. Every frame says who sent it (`i`, the sender's run), whom
 * the sender believes it talks to (`o`), the oldest message the sender still holds (`b`), and
 * the last message of the receiver's that the sender has delivered (`a`, meaningful only when
 * `o` names the receiver's run).
 */
interface Frame {
	/** Data, acknowledgement, hello, or signalling for the direct path. */
	readonly t: 'd' | 'a' | 'h' | 's';
	readonly i: string;
	readonly o: string | null;
	readonly b: number;
	readonly a: number;
	readonly s?: number;
	readonly m?: unknown;
}

function parseFrame(bytes: Uint8Array): Frame | undefined {
	let f: Partial<Frame>;
	try {
		f = JSON.parse(fromUtf8.decode(bytes)) as Partial<Frame>;
	} catch {
		return undefined;
	}
	const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
	if (typeof f !== 'object' || f === null) return undefined;
	if (f.t !== 'd' && f.t !== 'a' && f.t !== 'h' && f.t !== 's') return undefined;
	if (typeof f.i !== 'string' || (f.o !== null && typeof f.o !== 'string')) return undefined;
	if (!count(f.b) || !count(f.a) || (f.t === 'd' && !count(f.s))) return undefined;
	return f as Frame;
}

const MAX_EARLY = 512;
/** The relay forwards 20 frames a second, 60 in a burst, and the socket's pongs count too. */
const RATE_PER_SECOND = 16;
const BURST = 40;
/** Replaced runs of the peer remembered at once, so their late frames stay ignored. */
const RETIRED_KEPT = 64;

/**
 * The connection between the two players. It prefers a direct path, falls back to the relay,
 * and switches between them without losing or repeating a message: every message carries a
 * sequence number, the other side acknowledges what it delivered, and everything not yet
 * acknowledged goes out again after any reconnect or switch, and on a timer. The receiver
 * delivers each number once, in order, holding back any that arrive early.
 *
 * Frames leave at a steady pace under the relay's limit, and a frame waiting its turn is
 * never queued twice: a resend of a message already waiting, or a second acknowledgement,
 * folds into the one that waits, and every frame carries the latest acknowledgement when it
 * leaves. So a side asked for a lot at once falls behind for a moment rather than off the relay.
 *
 * Every page load is a new run with a random id. A run delivers only frames addressed to it,
 * which the other side can write only after hearing from it, so a frame recorded before this
 * run began is never delivered, whatever the encryption makes of it. Anything else is answered
 * with a hello addressed to its sender, and once that sender addresses this run back, it is
 * the peer and resends what it holds. A hello from the peer is answered with an acknowledgement,
 * which no side answers, so a peer that lost this run's greeting hears it again without the two
 * greeting each other forever. A run of the peer that has been replaced is ignored.
 */
export class Link extends Emitter<LinkEvents> {
	readonly instance: string;
	#state: LinkState = 'connecting';
	#everOpen = false;
	#peerPresent = false;

	readonly #cipher: Cipher;
	readonly #relay: RelayPath;
	readonly #connector: DirectConnector | null;
	#direct: Path | null = null;
	readonly #retransmitMs: number;
	#timer: ReturnType<typeof setInterval>;

	#nextSeq = 1;
	readonly #unacked = new Map<number, { readonly body: unknown; sentAt: number }>();

	#peer: string | null = null;
	/** Whether the peer's run has addressed this one since its socket last joined the relay. */
	#heard = false;
	/** A run of the peer that has not addressed this one yet, to which hellos go. */
	#candidate: string | null = null;
	/** Whether the candidate's frames were addressed to an earlier run of this side. */
	#candidateKnewAnother = false;
	readonly #retired = new Set<string>();
	#recvNext = 1;
	readonly #early = new Map<number, unknown>();

	#outbox: Promise<void> = Promise.resolve();
	#inbox: Promise<void> = Promise.resolve();
	/** Frames waiting for their turn to leave. */
	#ackDue = false;
	#helloDue = false;
	readonly #signals: unknown[] = [];
	/** Messages waiting to go out again, by sequence number. */
	readonly #due = new Set<number>();
	readonly #ratePerSecond: number;
	readonly #burst: number;
	#tokens: number;
	#refilledAt = Date.now();
	#pump: ReturnType<typeof setTimeout> | undefined;
	#pumpQueued = false;

	constructor(options: LinkOptions) {
		super();
		this.instance = options.instance ?? newInstance();
		this.#cipher = options.cipher;
		this.#relay = options.relay;
		this.#retransmitMs = options.retransmitMs ?? 1500;
		this.#ratePerSecond = options.ratePerSecond ?? RATE_PER_SECOND;
		this.#burst = options.burst ?? BURST;
		this.#tokens = this.#burst;
		this.#relay.listen({
			open: () => {
				this.#everOpen = true;
				this.#update();
				this.#hello();
				this.#flush();
			},
			close: () => this.#update(),
			frame: (frame) => this.#take(frame),
			peer: (present) => {
				this.#update();
				if (!present) return;
				// The socket that joined may be a new run, which ignores frames meant for another:
				// what this side holds goes again once the peer is heard, and the direct path waits
				// for that too.
				this.#heard = false;
				this.#hello();
			},
			failed: (failure) => this.emit('failed', failure)
		});
		this.#connector =
			options.direct?.({
				sendSignal: (message) => {
					this.#signals.push(message);
					this.#flush();
				},
				opened: (path) => this.#openDirect(path)
			}) ?? null;
		this.#timer = setInterval(() => this.#retransmit(), Math.max(50, this.#retransmitMs / 2));
		if (this.#relay.isOpen) {
			this.#everOpen = true;
			this.#update();
			this.#hello();
		}
	}

	get state(): LinkState {
		return this.#state;
	}

	/** Whether the other player can be reached right now. */
	get peerPresent(): boolean {
		return this.#peerPresent;
	}

	/** Messages sent but not yet acknowledged. */
	get pending(): number {
		return this.#unacked.size;
	}

	/** Sends a message, which arrives exactly once and in order, however long that takes. */
	send(body: unknown): void {
		if (this.#state === 'closed') return;
		const seq = this.#nextSeq++;
		this.#unacked.set(seq, { body, sentAt: Date.now() });
		this.#due.add(seq);
		this.#flush();
	}

	close(): void {
		if (this.#state === 'closed') return;
		clearInterval(this.#timer);
		clearTimeout(this.#pump);
		this.#connector?.close();
		this.#direct?.close();
		this.#direct = null;
		this.#relay.close();
		this.#state = 'closed';
		this.emit('state', 'closed');
	}

	#path(): Path | RelayPath | null {
		if (this.#direct?.isOpen) return this.#direct;
		return this.#relay.isOpen ? this.#relay : null;
	}

	#update() {
		if (this.#state === 'closed') return;
		const present = this.#relay.peerPresent || !!this.#direct?.isOpen;
		const state: LinkState = this.#direct?.isOpen
			? 'direct'
			: this.#relay.isOpen
				? 'relayed'
				: this.#everOpen
					? 'reconnecting'
					: 'connecting';
		if (state !== this.#state) {
			this.#state = state;
			this.emit('state', state);
		}
		if (present !== this.#peerPresent) {
			this.#peerPresent = present;
			this.emit('peer', present);
		}
	}

	#openDirect(path: Path) {
		if (this.#state === 'closed') return path.close();
		this.#direct?.close();
		this.#direct = path;
		path.listen({
			open: () => {
				this.#update();
				this.#hello();
				this.#resend();
			},
			close: () => {
				if (this.#direct !== path) return;
				this.#direct = null;
				this.#update();
				// Whatever was in flight on the direct path goes again over the relay.
				this.#resend();
				if (this.#relay.peerPresent && this.#heard) this.#connector?.start();
			},
			frame: (frame) => this.#take(frame)
		});
		if (path.isOpen) {
			this.#update();
			this.#hello();
			this.#resend();
		}
	}

	get #base(): number {
		const first = this.#unacked.keys().next();
		return first.done ? this.#nextSeq : first.value;
	}

	/** Seals a frame as things stand when its turn comes, and sends it. */
	#emitFrame(t: Frame['t'], m?: unknown, via?: Path | RelayPath, s?: number) {
		this.#outbox = this.#outbox.then(async () => {
			if (this.#state === 'closed') return;
			const o = t === 'h' ? (this.#candidate ?? this.#peer) : this.#peer;
			const frame: Frame = {
				t,
				i: this.instance,
				o,
				b: this.#base,
				// What this run delivered belongs to the peer's run, not to a candidate.
				a: o !== null && o === this.#peer ? this.#recvNext - 1 : 0,
				...(s === undefined ? {} : { s }),
				...(m === undefined ? {} : { m })
			};
			const sealed = await this.#cipher.seal(utf8.encode(JSON.stringify(frame)));
			(via ?? this.#path())?.send(sealed);
		});
	}

	/** Sends what waits, as fast as the pace allows, once there is a path to send it on. */
	#flush() {
		if (this.#pumpQueued || this.#pump !== undefined) return;
		this.#pumpQueued = true;
		queueMicrotask(() => {
			this.#pumpQueued = false;
			this.#drain();
		});
	}

	#drain() {
		this.#pump = undefined;
		if (this.#state === 'closed' || !this.#path()) return;
		const now = Date.now();
		this.#tokens = Math.min(
			this.#burst,
			this.#tokens + ((now - this.#refilledAt) / 1000) * this.#ratePerSecond
		);
		this.#refilledAt = now;
		while (this.#tokens >= 1 && this.#next()) this.#tokens -= 1;
		if (this.#helloDue || this.#ackDue || this.#signals.length || (this.#heard && this.#due.size)) {
			const wait = ((1 - this.#tokens) / this.#ratePerSecond) * 1000;
			this.#pump = setTimeout(() => this.#drain(), Math.max(1, Math.ceil(wait)));
		}
	}

	/** Sends the next frame that waits; false when none does. */
	#next(): boolean {
		if (this.#helloDue) {
			this.#helloDue = false;
			this.#emitFrame('h');
			return true;
		}
		if (this.#signals.length) {
			if (!this.#relay.isOpen) this.#signals.length = 0;
			else {
				this.#emitFrame('s', this.#signals.shift(), this.#relay);
				return true;
			}
		}
		// Messages wait until the peer's run is heard: a new run ignores frames meant for another.
		while (this.#heard && this.#due.size) {
			// The oldest first: the other side delivers in order, so it is the one it waits on.
			let seq = Infinity;
			for (const s of this.#due) seq = Math.min(seq, s);
			this.#due.delete(seq);
			const entry = this.#unacked.get(seq);
			if (!entry) continue;
			entry.sentAt = Date.now();
			// A data frame carries the acknowledgement as well.
			this.#ackDue = false;
			this.#emitFrame('d', entry.body, undefined, seq);
			return true;
		}
		if (this.#ackDue) {
			this.#ackDue = false;
			this.#emitFrame('a');
			return true;
		}
		return false;
	}

	#hello() {
		this.#helloDue = true;
		this.#flush();
	}

	#ack() {
		this.#ackDue = true;
		this.#flush();
	}

	/** Sends again everything not yet acknowledged. */
	#resend() {
		for (const seq of this.#unacked.keys()) this.#due.add(seq);
		this.#flush();
	}

	#retransmit() {
		if (!this.#path() || !this.#peerPresent) return;
		// A peer that has not been heard since it joined is greeted until it is.
		if (!this.#heard) this.#hello();
		const now = Date.now();
		for (const [seq, entry] of this.#unacked)
			if (now - entry.sentAt >= this.#retransmitMs) this.#due.add(seq);
		if (this.#due.size) this.#flush();
	}

	#take(sealed: Uint8Array) {
		this.#inbox = this.#inbox.then(async () => {
			if (this.#state === 'closed') return;
			const plain = await this.#cipher.open(sealed);
			const frame = plain && parseFrame(plain);
			if (frame) this.#receive(frame);
		});
	}

	#receive(f: Frame) {
		if (this.#retired.has(f.i)) return;
		if (f.o !== this.instance) {
			// Recorded before this run began, or from a run that has not heard it yet.
			if (f.i !== this.#peer) {
				this.#candidate = f.i;
				this.#candidateKnewAnother = f.o !== null;
			}
			this.#hello();
			return;
		}
		if (f.i !== this.#peer) {
			const restarted =
				this.#peer !== null || (this.#candidate === f.i && this.#candidateKnewAnother);
			if (this.#peer !== null) this.#retire(this.#peer);
			this.#peer = f.i;
			this.#candidate = null;
			this.#recvNext = f.b;
			this.#early.clear();
			this.emit('session', { restarted });
			this.#hello();
			this.#resend();
			this.#heard = true;
			// Signalling reaches only an addressed run, so the direct path starts now.
			if (!this.#direct?.isOpen && this.#relay.peerPresent) this.#connector?.start(true);
		} else if (!this.#heard) {
			this.#heard = true;
			this.#resend();
			if (!this.#direct?.isOpen && this.#relay.peerPresent) this.#connector?.start();
		}

		for (const seq of this.#unacked.keys()) {
			if (seq > f.a) break;
			this.#unacked.delete(seq);
		}

		if (f.b > this.#recvNext) {
			// Everything before b was delivered to an earlier run of this side.
			this.#recvNext = f.b;
			for (const seq of this.#early.keys()) if (seq < f.b) this.#early.delete(seq);
		}

		if (f.t === 'd') {
			if (f.s! >= this.#recvNext && this.#early.size < MAX_EARLY) this.#early.set(f.s!, f.m);
			this.#ack();
		} else if (f.t === 'h') {
			// The peer greets until it hears this run, so it may have lost what this run said.
			this.#ack();
		} else if (f.t === 's') {
			this.#connector?.signal(f.m);
		}

		while (this.#early.has(this.#recvNext)) {
			const body = this.#early.get(this.#recvNext);
			this.#early.delete(this.#recvNext++);
			if (this.#state === 'closed') return;
			this.emit('message', body);
		}
	}

	#retire(run: string) {
		this.#retired.add(run);
		if (this.#retired.size > RETIRED_KEPT)
			this.#retired.delete(this.#retired.values().next().value!);
	}
}
