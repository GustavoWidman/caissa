import type { OwnFace } from '#lib/store/index.ts';
import { FACE_PIECES, FACE_PROPS, propFits, type FacePiece, type FaceProp } from './render.ts';

/** The tile hues a player picks from. */
export const OWN_HUES = [0, 30, 60, 95, 140, 175, 200, 230, 260, 290, 320, 345] as const;

/** The props a player can give a piece: those that fit it, but the laurel, which stays Caissa's. */
export function ownProps(piece: FacePiece): FaceProp[] {
	return FACE_PROPS.filter((prop) => prop !== 'laurel' && propFits(prop, piece));
}

/** Every face a player can pick: each piece, bare or with one prop that fits it, on each hue. */
export const OWN_FACES: readonly OwnFace[] = FACE_PIECES.flatMap((piece) =>
	[null, ...ownProps(piece)].flatMap((prop) => OWN_HUES.map((hue) => ({ piece, hue, prop })))
);

/** A face drawn uniformly from `OWN_FACES`, for a player who has not picked one. */
export function randomOwnFace(random: () => number = Math.random): OwnFace {
	return OWN_FACES[Math.floor(random() * OWN_FACES.length)]!;
}
