import { afterEach, describe, expect, it } from 'vitest';
import { createCipher, newInvite } from './crypto.ts';
import { Link } from './link.ts';
import { MemoryRelay } from './testing.ts';
import { webrtcDirect } from './webrtc.ts';

/**
 * Just enough of RTCPeerConnection: an offer names the connection that made it, and once both
 * descriptions are set, the two DataChannels open onto each other, unless `reachable` says the
 * networks cannot see each other.
 */
const net = { reachable: true, made: [] as FakePeer[] };

class FakeChannel extends EventTarget {
	binaryType = 'blob';
	readyState: RTCDataChannelState = 'connecting';
	other: FakeChannel | null = null;
	onopen: (() => void) | null = null;
	onclose: (() => void) | null = null;
	onmessage: ((event: { data: unknown }) => void) | null = null;

	send(data: Uint8Array) {
		const copy = data.slice().buffer;
		setTimeout(() => this.other?.readyState === 'open' && this.other.onmessage?.({ data: copy }));
	}
	open() {
		this.readyState = 'open';
		this.onopen?.();
	}
	close() {
		for (const end of [this, this.other]) {
			if (!end || end.readyState === 'closed') continue;
			end.readyState = 'closed';
			end.onclose?.();
		}
	}
}

class FakePeer extends EventTarget {
	readonly id = net.made.length;
	iceGatheringState: RTCIceGatheringState = 'new';
	connectionState: RTCPeerConnectionState = 'new';
	localDescription: { type: string; sdp: string } | null = null;
	remote: FakePeer | null = null;
	channel: FakeChannel | null = null;

	constructor(readonly config: RTCConfiguration) {
		super();
		net.made.push(this);
	}
	createDataChannel() {
		return (this.channel = new FakeChannel());
	}
	async createOffer() {
		return { type: 'offer', sdp: `peer:${this.id}` };
	}
	async createAnswer() {
		return { type: 'answer', sdp: `peer:${this.id}` };
	}
	async setLocalDescription(description: { type: string; sdp: string }) {
		this.localDescription = description;
		setTimeout(() => {
			this.iceGatheringState = 'complete';
			this.dispatchEvent(new Event('icegatheringstatechange'));
		});
	}
	async setRemoteDescription({ type, sdp }: { type: string; sdp: string }) {
		this.remote = net.made[Number(sdp.split(':')[1])]!;
		if (type !== 'answer' || !net.reachable) return;
		const mine = this.channel!;
		const theirs = new FakeChannel();
		mine.other = theirs;
		theirs.other = mine;
		const remote = this.remote;
		setTimeout(() => {
			remote.dispatchEvent(Object.assign(new Event('datachannel'), { channel: theirs }));
			mine.open();
			theirs.open();
			this.connectionState = remote.connectionState = 'connected';
		});
	}
	close() {
		this.connectionState = 'closed';
		this.channel?.close();
	}
}

const links: Link[] = [];

afterEach(() => {
	for (const link of links.splice(0)) link.close();
	net.reachable = true;
	net.made = [];
});

async function until(test: () => boolean, ms = 3000): Promise<void> {
	const end = Date.now() + ms;
	while (!test()) {
		if (Date.now() > end) throw new Error('timed out');
		await new Promise((r) => setTimeout(r, 5));
	}
}

async function pair({ openMs = 200 } = {}) {
	const invite = newInvite();
	const relay = new MemoryRelay();
	const make = async (role: 'host' | 'guest') => {
		const link = new Link({
			cipher: await createCipher({ invite, role }),
			relay: relay.end(role),
			direct: webrtcDirect({
				role,
				RTCPeerConnection: FakePeer as unknown as typeof RTCPeerConnection,
				openMs,
				retryMs: [50]
			}),
			retransmitMs: 40
		});
		links.push(link);
		const got: unknown[] = [];
		link.on('message', (m) => void got.push(m));
		return { link, got };
	};
	const host = await make('host');
	const guest = await make('guest');
	relay.connect();
	return { relay, host, guest, make };
}

describe('webrtc direct path', () => {
	it('negotiates over the relay and moves messages onto the channel', async () => {
		const { host, guest } = await pair();
		await until(() => host.link.state === 'direct' && guest.link.state === 'direct');
		expect(net.made[0]!.config.iceServers).toEqual([{ urls: 'stun:stun.cloudflare.com:3478' }]);
		host.link.send('over the channel');
		await until(() => guest.got.length === 1);
		expect(guest.got).toEqual(['over the channel']);
	});

	it('stays on the relay when no direct route opens, and tries again later', async () => {
		net.reachable = false;
		const { host, guest } = await pair();
		await until(() => net.made.length >= 4);
		expect(host.link.state).toBe('relayed');
		host.link.send('still here');
		await until(() => guest.got.length === 1);
		net.reachable = true;
		await until(() => host.link.state === 'direct', 2000);
	});

	it('offers a direct path to a guest that reloaded as soon as its new run is heard', async () => {
		const { relay, host, guest, make } = await pair({ openMs: 10_000 });
		await until(() => host.link.state === 'direct');
		guest.link.close();
		relay.replace('guest');
		const fresh = await make('guest');
		relay.reconnect('guest');
		await until(() => host.link.state === 'direct' && fresh.link.state === 'direct', 2000);
		host.link.send('to the new run');
		await until(() => fresh.got.length === 1);
		expect(fresh.got).toEqual(['to the new run']);
	});

	it('falls back to the relay when the channel drops', async () => {
		const { host, guest } = await pair();
		await until(() => host.link.state === 'direct');
		const peers = net.made.length;
		net.reachable = false;
		net.made[0]!.channel!.close();
		await until(() => host.link.state === 'relayed');
		guest.link.send('via the relay');
		await until(() => host.got.length === 1);
		expect(net.made.length).toBeGreaterThan(peers);
	});
});
