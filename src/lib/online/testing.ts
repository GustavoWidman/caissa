import type { Role } from './crypto.ts';
import type { ConnectDirect } from './link.ts';
import type { Path, PathHandlers, RelayFailure, RelayHandlers, RelayPath } from './path.ts';

/** What the wire does to frames between two in-memory ends. */
export interface Faults {
	/** Chance that a frame is lost. */
	drop: number;
	/** Chance that a frame arrives twice. */
	duplicate: number;
	/** Each frame waits up to this long, so frames overtake each other. */
	jitterMs: number;
}

export const CLEAN: Faults = { drop: 0, duplicate: 0, jitterMs: 0 };

/** One end of an in-memory wire. */
class End {
	isOpen = false;
	handlers: PathHandlers | null = null;
	other: End | null = null;

	constructor(
		readonly wire: Wire,
		readonly role: Role
	) {}

	send(frame: Uint8Array): void {
		if (this.isOpen) this.wire.carry(this, frame);
	}
}

class Wire {
	faults: Faults = { ...CLEAN };
	/** Frames sent through the wire, after faults. */
	carried = 0;

	constructor(readonly random: () => number) {}

	carry(from: End, frame: Uint8Array) {
		const { drop, duplicate, jitterMs } = this.faults;
		if (this.random() < drop) return;
		const copies = this.random() < duplicate ? 2 : 1;
		for (let i = 0; i < copies; i++) {
			const copy = frame.slice();
			setTimeout(
				() => {
					const to = from.other;
					if (!from.isOpen || !to?.isOpen) return;
					this.carried++;
					to.handlers?.frame(copy);
				},
				Math.floor(this.random() * jitterMs)
			);
		}
	}
}

/**
 * A relay room in memory: two ends that see each other come and go, with faults on the wire
 * between them. `disconnect` and `reconnect` take one end off the relay and back.
 */
export class MemoryRelay {
	readonly host: MemoryRelayEnd;
	readonly guest: MemoryRelayEnd;
	readonly #wire: Wire;

	constructor(random: () => number = Math.random) {
		this.#wire = new Wire(random);
		this.host = new MemoryRelayEnd(this.#wire, 'host');
		this.guest = new MemoryRelayEnd(this.#wire, 'guest');
		this.host.other = this.guest;
		this.guest.other = this.host;
	}

	get faults(): Faults {
		return this.#wire.faults;
	}

	set faults(faults: Faults) {
		this.#wire.faults = faults;
	}

	/** Opens both ends, as when both players have the page open. */
	connect(): this {
		this.reconnect('host');
		this.reconnect('guest');
		return this;
	}

	end(role: Role): MemoryRelayEnd {
		return role === 'host' ? this.host : this.guest;
	}

	disconnect(role: Role): void {
		const end = this.end(role);
		if (!end.isOpen) return;
		end.isOpen = false;
		end.setPeer(false);
		end.handlers?.close();
		(end.other as MemoryRelayEnd).setPeer(false);
	}

	reconnect(role: Role): void {
		const end = this.end(role);
		if (end.isOpen || end.closed) return;
		end.isOpen = true;
		end.handlers?.open();
		if (end.other!.isOpen) {
			end.setPeer(true);
			(end.other as MemoryRelayEnd).setPeer(true);
		}
	}

	/** Replaces one end, as when that player's page reloads. */
	replace(role: Role): MemoryRelayEnd {
		this.disconnect(role);
		const old = this.end(role);
		const end = new MemoryRelayEnd(this.#wire, role);
		end.other = old.other;
		end.other!.other = end;
		if (role === 'host') (this as { host: MemoryRelayEnd }).host = end;
		else (this as { guest: MemoryRelayEnd }).guest = end;
		return end;
	}
}

export class MemoryRelayEnd extends End implements RelayPath {
	peerPresent = false;
	failure: RelayFailure | null = null;
	closed = false;
	declare handlers: RelayHandlers | null;

	listen(handlers: RelayHandlers): void {
		this.handlers = handlers;
	}

	setPeer(present: boolean) {
		if (this.peerPresent === present) return;
		this.peerPresent = present;
		this.handlers?.peer(present);
	}

	close(): void {
		this.closed = true;
		if (!this.isOpen) return;
		this.isOpen = false;
		this.setPeer(false);
		this.handlers?.close();
		(this.other as MemoryRelayEnd | null)?.setPeer(false);
	}
}

class MemoryPath extends End implements Path {
	listen(handlers: PathHandlers): void {
		this.handlers = handlers;
	}

	close(): void {
		for (const end of [this, this.other!]) {
			if (!end.isOpen) continue;
			end.isOpen = false;
			end.handlers?.close();
		}
	}
}

/**
 * Stands in for WebRTC: the host offers through the link's signalling, the guest answers, and
 * both get one end of an in-memory path that opens a moment later. `cut` breaks the open path
 * as a lost network would; `refuse` makes later attempts fail, as two strict NATs would.
 */
export class MemoryDirect {
	readonly #wire: Wire;
	readonly #paths = new Map<number, [MemoryPath, MemoryPath]>();
	#attempts = 0;
	refuse = false;
	current: MemoryPath | null = null;

	constructor(random: () => number = Math.random) {
		this.#wire = new Wire(random);
	}

	get faults(): Faults {
		return this.#wire.faults;
	}

	set faults(faults: Faults) {
		this.#wire.faults = faults;
	}

	cut(): void {
		this.current?.close();
		this.current = null;
	}

	connector(role: Role): ConnectDirect {
		return ({ sendSignal, opened }) => {
			let trying = false;
			return {
				start: (fresh) => {
					if (fresh) trying = false;
					if (role !== 'host' || trying || this.refuse) return;
					trying = true;
					const n = ++this.#attempts;
					const a = new MemoryPath(this.#wire, 'host');
					const b = new MemoryPath(this.#wire, 'guest');
					a.other = b;
					b.other = a;
					this.#paths.set(n, [a, b]);
					sendSignal({ kind: 'offer', n });
				},
				signal: (message) => {
					const { kind, n } = message as { kind: string; n: number };
					const pair = this.#paths.get(n);
					if (!pair) return;
					const mine = role === 'host' ? pair[0] : pair[1];
					if (kind === 'offer' && role === 'guest') {
						opened(mine);
						sendSignal({ kind: 'answer', n });
					} else if (kind === 'answer' && role === 'host') {
						trying = false;
						opened(mine);
						setTimeout(() => {
							for (const end of pair) {
								end.isOpen = true;
								end.handlers?.open();
							}
							this.current = pair[0];
						}, 1);
					}
				},
				close: () => {
					trying = false;
				}
			};
		};
	}
}
