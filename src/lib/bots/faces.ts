import {
	FACE_PROPS,
	propFits,
	type FacePiece,
	type FaceProp,
	type FaceSpec
} from '#lib/faces/render.ts';
import { botById, type Bot } from './roster.ts';

/** The piece a bot of this rating is drawn as: pawns for beginners up to kings for masters. */
export function pieceForRating(rating: number): FacePiece {
	if (rating < 1000) return 'pawn';
	if (rating < 1400) return 'knight';
	if (rating < 1800) return 'bishop';
	if (rating < 2400) return 'rook';
	if (rating < 2800) return 'queen';
	return 'king';
}

/**
 * The faces drawn by hand, by bot id. Bots of one piece differ by tile hue, props and accent.
 * Caissa, the goddess of chess, is a queen with a laurel whatever her rating.
 */
export const FACES: Readonly<Record<string, FaceSpec>> = {
	pip: { piece: 'pawn', hue: 95, props: ['freckles'], accent: 60 },
	juniper: { piece: 'pawn', hue: 140, props: ['beret', 'flower'], accent: 20 },
	otto: { piece: 'pawn', hue: 30, props: ['mustache', 'cap'], accent: 250 },
	marisol: { piece: 'pawn', hue: 330, props: ['headband', 'earring'], accent: 195 },
	bram: { piece: 'knight', hue: 210, props: ['roundGlasses', 'scarf'], accent: 40 },
	noor: { piece: 'knight', hue: 270, props: ['headband'], accent: 310 },
	felix: { piece: 'bishop', hue: 15, props: ['scarf'], accent: 25 },
	ingrid: { piece: 'bishop', hue: 180, props: ['roundGlasses', 'flower'], accent: 345 },
	dante: { piece: 'rook', hue: 0, props: ['beard', 'mustache'], accent: 55 },
	wen: { piece: 'rook', hue: 240, props: ['squareGlasses', 'bowTie'], accent: 190 },
	sasha: { piece: 'rook', hue: 300, props: ['earring', 'scarf'], accent: 340 },
	theo: { piece: 'queen', hue: 200, props: ['monocle', 'bowTie'], accent: 25 },
	vega: { piece: 'king', hue: 50, props: ['monocle', 'beard'], accent: 290 },
	caissa: { piece: 'queen', hue: 145, props: ['laurel'], accent: 100 }
};

/** Props a bot without a face of its own can draw from. The laurel stays Caissa's. */
const SPARE_PROPS: readonly FaceProp[] = FACE_PROPS.filter((p) => p !== 'laurel');

/** FNV-1a, so the same id always gives the same face. */
function hash(text: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
	return h >>> 0;
}

/**
 * A bot's face: its own from `FACES`, or one built from its rating, hue and id, the same on
 * every call. A built face has one or two props and an accent a third of the wheel from its tile.
 */
export function faceOf(bot: {
	readonly id: string;
	readonly rating: number;
	readonly hue: number;
}): FaceSpec {
	const own = FACES[bot.id];
	if (own) return own;
	const piece = pieceForRating(bot.rating);
	const h = hash(bot.id);
	const fits = SPARE_PROPS.filter((p) => propFits(p, piece));
	const first = fits[h % fits.length]!;
	const rest = fits.filter((p) => p !== first);
	const props = (h >>> 8) % 3 === 0 ? [first] : [first, rest[(h >>> 12) % rest.length]!];
	const accent = Math.round(bot.hue + 120 + ((h >>> 20) % 120)) % 360;
	return { piece, hue: bot.hue, props, accent };
}

/**
 * The face of the bot a game was played against. A bot no longer in the roster keeps the
 * piece of the rating it had, on a hue from its id.
 */
export function botFace(botId: string, rating: number): FaceSpec {
	return faceOf(botById(botId) ?? { id: botId, rating, hue: hash(botId) % 360 });
}

/** The coach and the face of the app. */
export const CAISSA_FACE: FaceSpec = FACES.caissa!;
