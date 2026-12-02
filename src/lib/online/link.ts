import { fromUtf8, randomBytes, toBase64Url, utf8 } from './bytes.ts';
import type { Cipher } from './crypto.ts';
import { Emitter } from './emitter.ts';
import type { Path, RelayFailure, RelayPath } from './path.ts';

/** What the UI shows about the connection. */
export type LinkState = 'connecting' | 'relayed' | 'direct' | 'reconnecting' | 'closed';

/** Negotiates a direct path, using the relay for its signalling. */
export interface DirectConnector {
	/** Tries for a direct path, if this side leads and none is open or being tried. */
	start(): void;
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
	/** This run's id, which must sort after every earlier run's. Fixed only in tests. */
	readonly instance?: string;
}

export interface LinkEvents {
	[event: string]: (...args: never[]) => void;
	/** A message from the other side, exactly once and in the order it was sent. */
	message: (body: unknown) => void;
	state: (state: LinkState) => void;
	peer: (present: boolean) => void;
	/**
	 * The first frame from a run of the other side's app this link has not heard before: the
	 * first contact, or a peer that reloaded, or this side being new to the peer. Messages sent
	 * before may be lost, so the game should compare notes.
	 */
	session: (info: { readonly restarted: boolean }) => void;
	failed: (failure: RelayFailure) => void;
}

/** A fresh run id: the start time, fixed-width so that later runs sort after, and a random tail. */
export function newInstance(now = Date.now()): string {
	return `${now.toString(36).padStart(9, '0')}.${toBase64Url(randomBytes(6))}`;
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

/**
 * The connection between the two players. It prefers a direct path, falls back to the relay,
 * and switches between them without losing or repeating a message: every message carries a
 * sequence number, the other side acknowledges what it delivered, and everything not yet
 * acknowledged goes out again after any reconnect or switch, and on a timer. The receiver
 * delivers each number once, in order, holding back any that arrive early.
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
	#recvNext = 1;
	readonly #early = new Map<number, unknown>();

	#outbox: Promise<void> = Promise.resolve();
	#inbox: Promise<void> = Promise.resolve();
	#ackDue = false;
	#helloDue = false;

	constructor(options: LinkOptions) {
		super();
		this.instance = options.instance ?? newInstance();
		this.#cipher = options.cipher;
		this.#relay = options.relay;
		this.#retransmitMs = options.retransmitMs ?? 1500;
		this.#relay.listen({
			open: () => {
				this.#everOpen = true;
				this.#update();
				this.#hello();
				this.#resend();
			},
			close: () => this.#update(),
			frame: (frame) => this.#take(frame),
			peer: (present) => {
				this.#update();
				if (!present) return;
				this.#hello();
				this.#resend();
				if (!this.#direct) this.#connector?.start();
			},
			failed: (failure) => this.emit('failed', failure)
		});
		this.#connector =
			options.direct?.({
				sendSignal: (message) => this.#emitFrame('s', message, this.#relay),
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
		this.#emitFrame('d', body, undefined, seq);
	}

	close(): void {
		if (this.#state === 'closed') return;
		clearInterval(this.#timer);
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
				if (this.#relay.peerPresent) this.#connector?.start();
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

	#emitFrame(t: Frame['t'], m?: unknown, via?: Path | RelayPath, s?: number) {
		this.#outbox = this.#outbox.then(async () => {
			if (this.#state === 'closed') return;
			const frame: Frame = {
				t,
				i: this.instance,
				o: this.#peer,
				b: this.#base,
				a: this.#recvNext - 1,
				...(s === undefined ? {} : { s }),
				...(m === undefined ? {} : { m })
			};
			const sealed = await this.#cipher.seal(utf8.encode(JSON.stringify(frame)));
			(via ?? this.#path())?.send(sealed);
		});
	}

	#hello() {
		if (this.#helloDue) return;
		this.#helloDue = true;
		queueMicrotask(() => {
			this.#helloDue = false;
			this.#emitFrame('h');
		});
	}

	#ack() {
		if (this.#ackDue) return;
		this.#ackDue = true;
		queueMicrotask(() => {
			this.#ackDue = false;
			this.#emitFrame('a');
		});
	}

	#resend() {
		const now = Date.now();
		for (const [seq, entry] of this.#unacked) {
			entry.sentAt = now;
			this.#emitFrame('d', entry.body, undefined, seq);
		}
	}

	#retransmit() {
		if (!this.#path() || !this.#peerPresent) return;
		const now = Date.now();
		for (const [seq, entry] of this.#unacked) {
			if (now - entry.sentAt < this.#retransmitMs) continue;
			entry.sentAt = now;
			this.#emitFrame('d', entry.body, undefined, seq);
		}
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
		if (this.#peer === null || f.i > this.#peer) {
			const restarted = this.#peer !== null || (f.o !== null && f.o !== this.instance);
			this.#peer = f.i;
			this.#recvNext = f.b;
			this.#early.clear();
			this.emit('session', { restarted });
			this.#hello();
			this.#resend();
		} else if (f.i < this.#peer) {
			// A frame from a run of the peer's app that has since been replaced.
			return;
		}

		if (f.o === this.instance) {
			for (const seq of this.#unacked.keys()) {
				if (seq > f.a) break;
				this.#unacked.delete(seq);
			}
		} else {
			this.#hello();
		}

		if (f.b > this.#recvNext) {
			// Everything before b was delivered to an earlier run of this side.
			this.#recvNext = f.b;
			for (const seq of this.#early.keys()) if (seq < f.b) this.#early.delete(seq);
		}

		if (f.t === 'd') {
			if (f.s! >= this.#recvNext && this.#early.size < MAX_EARLY) this.#early.set(f.s!, f.m);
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
}
