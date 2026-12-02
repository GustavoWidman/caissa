import { botFace } from '#lib/bots/faces.ts';
import type { OwnFace, Player } from '#lib/store/index.ts';
import type { FaceSpec } from './render.ts';

/** The player's own face, with an accent across the colour wheel from the tile. */
export function ownFaceSpec(face: OwnFace): FaceSpec {
	return {
		piece: face.piece,
		hue: face.hue,
		props: face.prop ? [face.prop] : [],
		accent: (face.hue + 150) % 360
	};
}

/** The name `newGame` gives the second person in a game on one device. */
export const FRIEND_NAME = 'Friend';

/**
 * The face of a player in a game: a bot's own, the one a friend on another device picked, the
 * player's face for the person using the app, and null for a friend at the same device, who is
 * drawn as an initial.
 */
export function playerFace(player: Player, own: OwnFace): FaceSpec | null {
	if (player.kind === 'bot') return botFace(player.botId, player.rating);
	if (player.kind === 'friend') return player.face ? ownFaceSpec(player.face) : null;
	return player.name === FRIEND_NAME ? null : ownFaceSpec(own);
}
