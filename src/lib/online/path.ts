/**
 * A path carries opaque frames between the two players: the relay's WebSocket, or a WebRTC
 * DataChannel when a direct route opens. Frames are already encrypted when they reach a path.
 */
export interface PathHandlers {
	open(): void;
	close(): void;
	frame(frame: Uint8Array): void;
}

export interface Path {
	readonly isOpen: boolean;
	/** Drops the frame when the path is not open. */
	send(frame: Uint8Array): void;
	close(): void;
	/** Replaces the handlers. */
	listen(handlers: PathHandlers): void;
}

/** Why the relay turned the socket away for good. */
export type RelayFailure = 'room-full';

export interface RelayHandlers extends PathHandlers {
	/** Whether the other player's socket is in the room. */
	peer(present: boolean): void;
	failed(failure: RelayFailure): void;
}

export interface RelayPath extends Omit<Path, 'listen'> {
	readonly peerPresent: boolean;
	readonly failure: RelayFailure | null;
	listen(handlers: RelayHandlers): void;
}

/** The relay's close codes, as `relay/server.ts` sends them. */
export const RELAY_CLOSE = {
	roomFull: 4409,
	busy: 4503,
	rateLimited: 4429,
	idle: 4408,
	expired: 4410
} as const;

/** The part of the DOM's WebSocket the relay path uses. */
export interface SocketLike {
	binaryType: BinaryType;
	readonly readyState: number;
	send(data: string | Uint8Array<ArrayBuffer>): void;
	close(code?: number, reason?: string): void;
	onopen: ((event: Event) => void) | null;
	onclose: ((event: CloseEvent) => void) | null;
	onmessage: ((event: MessageEvent) => void) | null;
	onerror: ((event: Event) => void) | null;
}

export interface RelaySocketOptions {
	readonly url: string;
	/** The subprotocols the socket asks for, which carry the room's admission token. */
	readonly protocols?: readonly string[];
	readonly connect?: (url: string, protocols: readonly string[]) => SocketLike;
	/** The first reconnect waits this long, doubling up to `maxBackoffMs`. */
	readonly backoffMs?: number;
	readonly maxBackoffMs?: number;
	/** A socket that hears nothing for this long, pings included, is presumed dead. */
	readonly silenceMs?: number;
	/**
	 * How long a full room is tried again before giving up. The relay frees the place of a
	 * socket that has gone silent, as this device's own old one after a network switch.
	 */
	readonly fullRetryMs?: number;
	readonly random?: () => number;
}

const OPEN = 1;

/**
 * The relay's WebSocket. It reconnects with exponential backoff and jitter whenever the socket
 * drops, answers the relay's pings, and reconnects when the relay goes quiet for longer than
 * its pings allow. A room that stays full for `fullRetryMs` ends it for good; a busy relay is
 * tried again for as long as it takes.
 */
export class RelaySocket implements RelayPath {
	peerPresent = false;
	failure: RelayFailure | null = null;
	#socket: SocketLike | null = null;
	#handlers: RelayHandlers | null = null;
	#closed = false;
	#attempt = 0;
	#retry: ReturnType<typeof setTimeout> | undefined;
	/** When the room was first found full since a socket last opened. */
	#fullSince: number | null = null;
	#silence: ReturnType<typeof setTimeout> | undefined;
	readonly #o: Required<RelaySocketOptions>;

	constructor(options: RelaySocketOptions) {
		this.#o = {
			connect: (url, protocols) => new WebSocket(url, [...protocols]) as SocketLike,
			protocols: [],
			backoffMs: 500,
			maxBackoffMs: 15_000,
			silenceMs: 60_000,
			fullRetryMs: 120_000,
			random: Math.random,
			...options
		};
		this.#dial();
	}

	get isOpen(): boolean {
		return this.#socket?.readyState === OPEN;
	}

	listen(handlers: RelayHandlers): void {
		this.#handlers = handlers;
	}

	send(frame: Uint8Array): void {
		if (this.isOpen) this.#socket!.send(frame as Uint8Array<ArrayBuffer>);
	}

	/** Dials again at once instead of waiting out the backoff, as when the device comes back online. */
	retryNow(): void {
		if (this.#closed || this.#socket) return;
		clearTimeout(this.#retry);
		this.#dial();
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		clearTimeout(this.#retry);
		clearTimeout(this.#silence);
		const socket = this.#socket;
		this.#socket = null;
		socket?.close(1000, 'leaving');
		if (socket) this.#lost();
	}

	#dial() {
		const socket = this.#o.connect(this.#o.url, this.#o.protocols);
		socket.binaryType = 'arraybuffer';
		this.#socket = socket;
		socket.onopen = () => {
			if (this.#socket !== socket) return;
			this.#attempt = 0;
			this.#fullSince = null;
			this.#heard();
			this.#handlers?.open();
		};
		socket.onmessage = (event) => {
			if (this.#socket !== socket) return;
			this.#heard();
			if (typeof event.data === 'string') return this.#control(socket, event.data);
			this.#handlers?.frame(new Uint8Array(event.data as ArrayBuffer));
		};
		socket.onclose = (event) => {
			if (this.#socket !== socket) return;
			this.#socket = null;
			clearTimeout(this.#silence);
			const now = Date.now();
			if (event.code === RELAY_CLOSE.roomFull) this.#fullSince ??= now;
			if (event.code === RELAY_CLOSE.roomFull && now - this.#fullSince! >= this.#o.fullRetryMs) {
				this.#closed = true;
				this.failure = 'room-full';
				this.#lost();
				this.#handlers?.failed('room-full');
				return;
			}
			this.#lost();
			this.#schedule();
		};
		socket.onerror = () => undefined;
	}

	#control(socket: SocketLike, text: string) {
		let frame: { t?: unknown; n?: unknown };
		try {
			frame = JSON.parse(text) as typeof frame;
		} catch {
			return;
		}
		if (frame.t === 'ping') socket.send('{"t":"pong"}');
		else if (frame.t === 'peers') this.#presence(frame.n === 2);
		else if (frame.t === 'join') this.#presence(true);
		else if (frame.t === 'leave') this.#presence(false);
	}

	#presence(present: boolean) {
		if (this.peerPresent === present) return;
		this.peerPresent = present;
		this.#handlers?.peer(present);
	}

	#lost() {
		this.#presence(false);
		this.#handlers?.close();
	}

	#heard() {
		clearTimeout(this.#silence);
		this.#silence = setTimeout(() => {
			const socket = this.#socket;
			if (!socket) return;
			// The browser may take minutes to notice a dead socket; drop it now.
			socket.onclose = null;
			socket.close(4000, 'silent');
			this.#socket = null;
			this.#lost();
			this.#schedule();
		}, this.#o.silenceMs);
	}

	#schedule() {
		if (this.#closed) return;
		const ceiling = Math.min(this.#o.maxBackoffMs, this.#o.backoffMs * 2 ** this.#attempt++);
		this.#retry = setTimeout(() => this.#dial(), ceiling / 2 + (this.#o.random() * ceiling) / 2);
	}
}
