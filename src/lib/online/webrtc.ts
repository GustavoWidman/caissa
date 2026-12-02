import type { Role } from './crypto.ts';
import type { ConnectDirect, DirectCallbacks, DirectConnector } from './link.ts';
import type { Path, PathHandlers } from './path.ts';

export const DEFAULT_ICE_SERVERS: readonly RTCIceServer[] = [
	{ urls: 'stun:stun.cloudflare.com:3478' }
];

export interface DirectOptions {
	readonly role: Role;
	/** STUN servers for finding each side's public address. There is no TURN: without a direct route, the game stays on the relay. */
	readonly iceServers?: readonly RTCIceServer[];
	readonly RTCPeerConnection?: typeof RTCPeerConnection;
	/** How long to gather candidates before sending a description with those found so far. */
	readonly gatherMs?: number;
	/** An attempt that has not opened a channel by then is abandoned. */
	readonly openMs?: number;
	/** The waits before each further attempt after a failure; the last one repeats. */
	readonly retryMs?: readonly number[];
}

type Signal =
	| { readonly kind: 'offer'; readonly n: number; readonly sdp: string }
	| { readonly kind: 'answer'; readonly n: number; readonly sdp: string };

function isSignal(value: unknown): value is Signal {
	const v = value as Partial<Signal> | null;
	return (
		typeof v === 'object' &&
		v !== null &&
		(v.kind === 'offer' || v.kind === 'answer') &&
		Number.isSafeInteger(v.n) &&
		typeof v.sdp === 'string'
	);
}

interface Hooks {
	opened(): void;
	closed(wasOpen: boolean): void;
}

/** A DataChannel as a path. The hooks hear of its opening and closing before the link does. */
class ChannelPath implements Path {
	#channel: RTCDataChannel | null = null;
	#handlers: PathHandlers | null = null;
	#closed = false;
	#wasOpen = false;

	constructor(
		readonly pc: RTCPeerConnection,
		readonly hooks: Hooks
	) {
		pc.addEventListener('connectionstatechange', () => {
			if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.close();
		});
	}

	get isOpen(): boolean {
		return !this.#closed && this.#channel?.readyState === 'open';
	}

	attach(channel: RTCDataChannel) {
		this.#channel = channel;
		channel.binaryType = 'arraybuffer';
		channel.onopen = () => this.#opened();
		channel.onclose = () => this.close();
		channel.onmessage = (event) => {
			if (event.data instanceof ArrayBuffer) this.#handlers?.frame(new Uint8Array(event.data));
		};
		if (channel.readyState === 'open') queueMicrotask(() => this.#opened());
	}

	#opened() {
		if (this.#closed || this.#wasOpen) return;
		this.#wasOpen = true;
		this.hooks.opened();
		this.#handlers?.open();
	}

	listen(handlers: PathHandlers): void {
		this.#handlers = handlers;
	}

	send(frame: Uint8Array): void {
		if (this.isOpen) this.#channel!.send(frame as Uint8Array<ArrayBuffer>);
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#channel?.close();
		this.pc.close();
		this.hooks.closed(this.#wasOpen);
		this.#handlers?.close();
	}
}

function gathered(pc: RTCPeerConnection, ms: number): Promise<void> {
	if (pc.iceGatheringState === 'complete') return Promise.resolve();
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			pc.removeEventListener('icegatheringstatechange', check);
			resolve();
		};
		const check = () => {
			if (pc.iceGatheringState === 'complete') done();
		};
		const timer = setTimeout(done, ms);
		pc.addEventListener('icegatheringstatechange', check);
	});
}

/**
 * Negotiates a WebRTC DataChannel over the link's signalling. The host offers and the guest
 * answers, each sending its description once candidate gathering completes, so no separate
 * candidate messages are needed. A failed attempt waits before the next one; an open channel
 * that drops starts the waits over.
 *
 * Returns undefined where WebRTC is missing, which leaves the game on the relay.
 */
export function webrtcDirect(options: DirectOptions): ConnectDirect | undefined {
	const RTC = options.RTCPeerConnection ?? globalThis.RTCPeerConnection;
	if (!RTC) return undefined;
	const iceServers = [...(options.iceServers ?? DEFAULT_ICE_SERVERS)];
	const gatherMs = options.gatherMs ?? 3000;
	const openMs = options.openMs ?? 15_000;
	const retryMs = options.retryMs ?? [5_000, 20_000, 60_000];

	return ({ sendSignal, opened }: DirectCallbacks): DirectConnector => {
		let n = 0;
		let current: ChannelPath | null = null;
		let failures = 0;
		let notBefore = 0;
		let deferred: ReturnType<typeof setTimeout> | undefined;
		let watchdog: ReturnType<typeof setTimeout> | undefined;
		let closed = false;
		/** Attempts dropped for a new run of the other side, which count as no failure. */
		const dropped = new WeakSet<ChannelPath>();

		const fresh = () => {
			current?.close();
			clearTimeout(watchdog);
			const path: ChannelPath = new ChannelPath(new RTC({ iceServers }), {
				opened: () => {
					failures = 0;
					clearTimeout(watchdog);
				},
				closed: (wasOpen) => {
					if (current === path) current = null;
					if (wasOpen || dropped.has(path)) return;
					failures++;
					notBefore = Date.now() + retryMs[Math.min(failures, retryMs.length) - 1]!;
				}
			});
			current = path;
			watchdog = setTimeout(() => {
				if (current === path && !path.isOpen) path.close();
			}, openMs);
			return path;
		};

		const offer = async () => {
			if (closed || current) return;
			const attempt = ++n;
			const path = fresh();
			const { pc } = path;
			path.attach(pc.createDataChannel('caissa', { ordered: true }));
			opened(path);
			try {
				await pc.setLocalDescription(await pc.createOffer());
				await gathered(pc, gatherMs);
				if (current !== path || attempt !== n) return;
				sendSignal({ kind: 'offer', n: attempt, sdp: pc.localDescription!.sdp });
			} catch {
				path.close();
			}
		};

		return {
			start(fresh = false) {
				if (options.role !== 'host' || closed) return;
				if (fresh && current && !current.isOpen) {
					// Made for a run of the other side that may be gone: no answer would come.
					const stale = current;
					current = null;
					clearTimeout(watchdog);
					dropped.add(stale);
					stale.close();
				}
				if (fresh) {
					failures = 0;
					notBefore = 0;
				}
				if (current) return;
				clearTimeout(deferred);
				const wait = notBefore - Date.now();
				if (wait > 0) deferred = setTimeout(() => void offer(), wait);
				else void offer();
			},
			async signal(message) {
				if (closed || !isSignal(message)) return;
				if (message.kind === 'offer' && options.role === 'guest') {
					n = message.n;
					const path = fresh();
					const { pc } = path;
					pc.addEventListener('datachannel', (event) => path.attach(event.channel));
					opened(path);
					try {
						await pc.setRemoteDescription({ type: 'offer', sdp: message.sdp });
						await pc.setLocalDescription(await pc.createAnswer());
						await gathered(pc, gatherMs);
						if (current !== path) return;
						sendSignal({ kind: 'answer', n: message.n, sdp: pc.localDescription!.sdp });
					} catch {
						path.close();
					}
				} else if (message.kind === 'answer' && options.role === 'host' && message.n === n) {
					const path = current;
					try {
						await path?.pc.setRemoteDescription({ type: 'answer', sdp: message.sdp });
					} catch {
						path?.close();
					}
				}
			},
			close() {
				closed = true;
				clearTimeout(deferred);
				clearTimeout(watchdog);
				current?.close();
				current = null;
			}
		};
	};
}
