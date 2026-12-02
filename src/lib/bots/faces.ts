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
 * The faces drawn by hand, by bot id. Bots of one piece differ by tile hue, props and accent,
 * and the props suit the personality: scarves and headbands for attackers, glasses for
 * bookworms, monocles for grinders, flowers for gambiteers, earrings for tricksters.
 * Caissa, the goddess of chess, is a queen with a laurel whatever her rating.
 */
export const FACES: Readonly<Record<string, FaceSpec>> = {
	pip: { piece: 'pawn', hue: 95, props: ['freckles'], accent: 60 },
	tobi: { piece: 'pawn', hue: 45, props: ['mustache', 'bowTie'], accent: 200 },
	hana: { piece: 'pawn', hue: 200, props: ['cap'], accent: 30 },
	juniper: { piece: 'pawn', hue: 140, props: ['beret', 'flower'], accent: 20 },
	ravi: { piece: 'pawn', hue: 320, props: ['mustache', 'earring'], accent: 50 },
	elif: { piece: 'pawn', hue: 285, props: ['roundGlasses', 'flower'], accent: 330 },
	otto: { piece: 'pawn', hue: 30, props: ['mustache', 'cap'], accent: 250 },
	mateus: { piece: 'pawn', hue: 120, props: ['beret', 'flower'], accent: 40 },
	zara: { piece: 'pawn', hue: 0, props: ['headphones'], accent: 180 },
	henrik: { piece: 'pawn', hue: 190, props: ['monocle', 'beard'], accent: 30 },
	marisol: { piece: 'pawn', hue: 330, props: ['headband', 'earring'], accent: 195 },
	kasia: { piece: 'pawn', hue: 225, props: ['cap', 'bowTie'], accent: 30 },
	bram: { piece: 'knight', hue: 210, props: ['roundGlasses', 'scarf'], accent: 40 },
	kofi: { piece: 'knight', hue: 20, props: ['headband', 'scarf'], accent: 200 },
	linh: { piece: 'knight', hue: 300, props: ['squareGlasses'], accent: 60 },
	diego: { piece: 'knight', hue: 80, props: ['mustache', 'cap'], accent: 160 },
	noor: { piece: 'knight', hue: 270, props: ['headband'], accent: 310 },
	saoirse: { piece: 'knight', hue: 150, props: ['beret', 'freckles'], accent: 100 },
	felix: { piece: 'bishop', hue: 15, props: ['scarf'], accent: 25 },
	bogdan: { piece: 'bishop', hue: 60, props: ['mustache', 'bowTie'], accent: 230 },
	yuki: { piece: 'bishop', hue: 330, props: ['freckles', 'headphones'], accent: 20 },
	tariq: { piece: 'bishop', hue: 105, props: ['beard', 'earring'], accent: 280 },
	ingrid: { piece: 'bishop', hue: 180, props: ['roundGlasses', 'flower'], accent: 345 },
	anouk: { piece: 'bishop', hue: 250, props: ['squareGlasses'], accent: 40 },
	dante: { piece: 'rook', hue: 0, props: ['beard', 'mustache'], accent: 55 },
	rafael: { piece: 'rook', hue: 35, props: ['mustache', 'flower'], accent: 200 },
	greta: { piece: 'rook', hue: 205, props: ['bowTie'], accent: 30 },
	leilani: { piece: 'rook', hue: 160, props: ['headphones', 'flower'], accent: 300 },
	farid: { piece: 'rook', hue: 90, props: ['mustache', 'bowTie'], accent: 250 },
	wen: { piece: 'rook', hue: 240, props: ['squareGlasses', 'bowTie'], accent: 190 },
	esperanza: { piece: 'rook', hue: 340, props: ['earring', 'flower'], accent: 160 },
	arjun: { piece: 'rook', hue: 25, props: ['beard', 'scarf'], accent: 200 },
	beatriz: { piece: 'rook', hue: 130, props: ['freckles', 'flower'], accent: 40 },
	sasha: { piece: 'rook', hue: 300, props: ['earring', 'scarf'], accent: 340 },
	emeka: { piece: 'rook', hue: 60, props: ['squareGlasses', 'headphones'], accent: 150 },
	mei: { piece: 'rook', hue: 220, props: ['roundGlasses', 'earring'], accent: 10 },
	sione: { piece: 'queen', hue: 170, props: ['freckles', 'headphones'], accent: 120 },
	oksana: { piece: 'queen', hue: 75, props: ['bowTie', 'earring'], accent: 250 },
	theo: { piece: 'queen', hue: 200, props: ['monocle', 'bowTie'], accent: 25 },
	lars: { piece: 'queen', hue: 10, props: ['beard', 'scarf'], accent: 200 },
	imani: { piece: 'queen', hue: 290, props: ['earring', 'flower'], accent: 60 },
	joaquin: { piece: 'queen', hue: 140, props: ['monocle', 'mustache'], accent: 30 },
	vega: { piece: 'king', hue: 50, props: ['monocle', 'beard'], accent: 290 },
	desmond: { piece: 'king', hue: 110, props: ['beard', 'flower'], accent: 20 },
	liesel: { piece: 'king', hue: 280, props: ['roundGlasses', 'bowTie'], accent: 300 },
	yusuf: { piece: 'king', hue: 220, props: ['beard', 'bowTie'], accent: 160 },
	chiara: { piece: 'king', hue: 320, props: ['monocle', 'earring'], accent: 140 },
	rustam: { piece: 'king', hue: 15, props: ['mustache', 'scarf'], accent: 210 },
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
