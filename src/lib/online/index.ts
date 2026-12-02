import {
	createCipher,
	relayProtocols,
	relayToken,
	relayUrl,
	type Invite,
	type Role
} from './crypto.ts';
import { Link } from './link.ts';
import { RelaySocket } from './path.ts';
import { webrtcDirect } from './webrtc.ts';

/**
 * Opens the link to the other player: the relay on `origin`, sealed with the invite's key,
 * and a direct WebRTC path whenever one opens.
 */
export async function openLink(options: {
	readonly invite: Invite;
	readonly role: Role;
	/** The site serving the relay at `/relay/<room>`; the page's own by default. */
	readonly origin?: string;
	readonly iceServers?: readonly RTCIceServer[];
}): Promise<Link> {
	const { invite, role } = options;
	const origin = options.origin ?? location.origin;
	return new Link({
		cipher: await createCipher({ invite, role }),
		relay: new RelaySocket({
			url: relayUrl(origin, invite.room),
			protocols: relayProtocols(relayToken(invite.key))
		}),
		direct: webrtcDirect({ role, iceServers: options.iceServers })
	});
}

export { inviteUrl, newInvite, parseInvite, type Invite, type Role } from './crypto.ts';
export type { Link, LinkState } from './link.ts';
export { phaseOf, draftOf, isOpening, isReady, type LobbyPhase, type LobbyState } from './lobby.ts';
export {
	OnlineMatch,
	friendGame,
	type Kept,
	type Offers,
	type Pending,
	type Resume
} from './match.svelte.ts';
export { PROTOCOL_VERSION, type Profile } from './protocol.ts';
export { NO_AIDS, aidsByColor, openingTerms, type Terms } from './terms.ts';
