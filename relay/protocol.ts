import { createHash } from 'node:crypto';

/**
 * What a relay and its clients agree on, whatever program runs the relay: the subprotocol, how a
 * token names its room, and the codes a relay closes a socket with.
 */

/** The subprotocol the relay speaks, which it echoes to a socket it admits. */
export const PROTOCOL = 'caissa.v1';

/** The room a token admits to: the first 16 bytes of the SHA-256 of its text, URL-safe base64. */
export function roomOf(token: string): string {
	return createHash('sha256').update(token).digest().subarray(0, 16).toString('base64url');
}

export const CLOSE = {
	/** The room already holds two sockets, both live. */
	roomFull: 4409,
	/** The relay holds as many rooms as it may, or the client has opened as many as it may. */
	busy: 4503,
	/** Far more messages than the rate limit allows, for long: a flood, not a burst. */
	rateLimited: 4429,
	/** Nothing received from the socket for `idleSocketMs`, or for `staleSocketMs` when a newcomer wants its place. */
	idle: 4408,
	/** No frame forwarded in the room for `idleRoomMs`, or no other socket for `loneRoomMs`. */
	expired: 4410,
	/** The relay is shutting down. */
	goingAway: 1001
} as const;
