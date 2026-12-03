//! What a relay and its clients agree on, whatever program runs the relay: the subprotocol, how
//! a token names its room, and the codes a relay closes a socket with. `relay/protocol.ts` holds
//! the same for the clients and the tests.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};

/// The subprotocol the relay speaks, which it echoes to a socket it admits.
pub const PROTOCOL: &str = "caissa.v1";

/// The room a token admits to: the first 16 bytes of the SHA-256 of its text, URL-safe base64.
pub fn room_of(token: &str) -> String {
    URL_SAFE_NO_PAD.encode(&Sha256::digest(token.as_bytes())[..16])
}

/// The codes the relay closes a socket with.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u16)]
pub enum Close {
    /// The room already holds two sockets, both live.
    RoomFull = 4409,
    /// The relay holds as many rooms as it may, or the client has opened as many as it may.
    Busy = 4503,
    /// Far more messages than the rate limit allows, for long: a flood, not a burst.
    RateLimited = 4429,
    /// Nothing received from the socket for `idle_socket_ms`, or for `stale_socket_ms` when a
    /// newcomer wants its place.
    Idle = 4408,
    /// No frame forwarded in the room for `idle_room_ms`, or no other socket for `lone_room_ms`.
    Expired = 4410,
    /// The relay is shutting down.
    GoingAway = 1001,
    /// A frame larger than `max_frame_bytes`, the standard WebSocket code.
    TooBig = 1009,
    /// A frame that breaks the WebSocket protocol, the standard WebSocket code.
    ProtocolError = 1002,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_a_room_by_the_hash_of_its_token() {
        assert_eq!(room_of("token-of-the-main-room"), "4e1v2Jp3ylZY_rp7iP5WHA");
        assert_eq!(
            room_of("vm-check-admission-token"),
            "MLrpVEFdri5vL3-VLWu0Cg"
        );
    }
}
