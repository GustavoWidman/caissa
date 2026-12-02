/**
 * Piece folk: every face is a chess piece with a face, an ivory body with ink features on a
 * tile of its own hue, plus a few props in an accent colour.
 *
 * The drawing is pure: `faceMarkup` returns the inner markup of an SVG in the coordinates of
 * `faceViewBox`. Shapes carry a paint class instead of a colour, so the component that hosts
 * them decides the colours from the theme's tokens:
 *
 * - `f-iv` ivory fill, `f-ink` ink fill, `f-ln` ink stroke, `f-ac` accent fill.
 *
 * The pieces are drawn on a 100 by 100 board and cropped to their head and shoulders.
 */

export const FACE_PIECES = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'] as const;
export type FacePiece = (typeof FACE_PIECES)[number];

export const MOODS = ['neutral', 'pleased', 'smug', 'surprised', 'worried', 'beaten'] as const;
export type Mood = (typeof MOODS)[number];

export const FACE_PROPS = [
	'roundGlasses',
	'squareGlasses',
	'monocle',
	'mustache',
	'beard',
	'freckles',
	'beret',
	'cap',
	'headband',
	'scarf',
	'bowTie',
	'headphones',
	'earring',
	'flower',
	'laurel'
] as const;
export type FaceProp = (typeof FACE_PROPS)[number];

export interface FaceSpec {
	readonly piece: FacePiece;
	/** The tile's OKLCH hue, 0 to 360. */
	readonly hue: number;
	/** Drawn in the order of `FACE_PROPS`, whatever the order here. */
	readonly props: readonly FaceProp[];
	/** The props' OKLCH hue, 0 to 360. */
	readonly accent: number;
}

/**
 * `full` draws every feature. `simple` is for faces under about 32px: a closer crop, heavier
 * lines and larger eyes, without the details too small to see.
 */
export type FaceDetail = 'full' | 'simple';

/** Below this size in CSS pixels a face is drawn with `simple` detail. */
export const SIMPLE_BELOW_PX = 32;

export const detailFor = (size: number): FaceDetail => (size < SIMPLE_BELOW_PX ? 'simple' : 'full');

type Box = readonly [x: number, y: number, width: number, height: number];

/** Where the features of a piece that faces the viewer sit. */
interface Front {
	/** The point between the eyes, and the distance from it to each eye. */
	readonly cx: number;
	readonly cy: number;
	readonly s: number;
	/** The head's edges at eye level. */
	readonly left: number;
	readonly right: number;
	/** The y of the scarf and the bow tie. */
	readonly neck: number;
	/** The neck's width there. */
	readonly neckLeft: number;
	readonly neckRight: number;
	/** Where an earring hangs and a flower is tucked. */
	readonly ear: readonly [number, number];
	readonly flower: readonly [number, number];
	/** The top of a headband, or null where a crown takes its place. */
	readonly band: { readonly y: number; readonly left: number; readonly right: number } | null;
	/** The radius of a laurel wreath around the face. */
	readonly wreath: number;
}

interface Anatomy {
	/** Ivory shapes, as markup with no paint. */
	readonly body: string;
	/** Ink lines that are part of the piece itself, as path data, such as the bishop's slit. */
	readonly marks: string;
	readonly crop: Box;
	/** The closer crop for `simple` detail. */
	readonly tight: Box;
	/** Null for the knight, which is drawn in profile. */
	readonly front: Front | null;
	/** A crown or battlements on top, which a hat would hide. */
	readonly crowned: boolean;
}

const ANATOMY: Readonly<Record<FacePiece, Anatomy>> = {
	pawn: {
		body:
			'<circle cx="50" cy="35" r="16"/><rect x="36" y="50" width="28" height="6" rx="3"/>' +
			'<path d="M40 55h20c1 9 4 17 9 24H31c5-7 8-15 9-24z"/><rect x="26" y="78" width="48" height="10" rx="4"/>',
		marks: '',
		crop: [19, 13, 62, 62],
		tight: [26, 16, 48, 48],
		front: {
			cx: 50,
			cy: 35,
			s: 6,
			left: 34,
			right: 66,
			neck: 49.5,
			neckLeft: 35,
			neckRight: 65,
			ear: [64.2, 42.6],
			flower: [38.5, 23.5],
			band: { y: 26.4, left: 34.6, right: 65.4 },
			wreath: 17.5
		},
		crowned: false
	},
	knight: {
		body:
			'<path d="M33 78C33 68 37 60 45 55C40 56 33 57 29 55C25 53 24 49 26 46L41 30L44 19L51 26C64 27 72 39 71 54C70 64 67 72 69 78Z"/>' +
			'<rect x="26" y="77" width="48" height="11" rx="4"/>',
		marks: '',
		crop: [19, 14, 58, 58],
		tight: [22, 17, 48, 48],
		front: null,
		crowned: false
	},
	bishop: {
		body:
			'<circle cx="50" cy="15" r="5"/><path d="M50 20c11 6 15 17 11 30H39c-4-13 0-24 11-30z"/>' +
			'<rect x="37" y="50" width="26" height="6" rx="3"/><path d="M41 56h18c1 8 4 15 9 21H32c5-6 8-13 9-21z"/>' +
			'<rect x="27" y="77" width="46" height="10" rx="4"/>',
		marks: 'M55.6 24.6l-6 8',
		crop: [24, 9, 52, 52],
		tight: [28, 9, 44, 44],
		front: {
			cx: 50,
			cy: 40,
			s: 5,
			left: 38.4,
			right: 61.6,
			neck: 49.5,
			neckLeft: 36,
			neckRight: 64,
			ear: [60.2, 46],
			flower: [42.5, 27],
			band: { y: 30.6, left: 40.6, right: 59.4 },
			wreath: 14
		},
		crowned: false
	},
	rook: {
		body: '<path d="M29 18h9v7h6v-7h12v7h6v-7h9v17H29z"/><path d="M34 35h32l2 39H32z"/><rect x="26" y="74" width="48" height="12" rx="4"/>',
		marks: '',
		crop: [21, 15, 58, 58],
		tight: [27, 18, 46, 46],
		front: {
			cx: 50,
			cy: 51,
			s: 7,
			left: 33.6,
			right: 66.4,
			neck: 62.5,
			neckLeft: 32.6,
			neckRight: 67.4,
			ear: [66.4, 57],
			flower: [37.5, 39.5],
			band: { y: 38.5, left: 33.8, right: 66.2 },
			wreath: 18
		},
		crowned: true
	},
	queen: {
		body:
			'<path d="M30 28L36 40L40 24L46 38L50 22L54 38L60 24L64 40L70 28L66 44H34z"/>' +
			'<circle cx="30" cy="26" r="3"/><circle cx="40" cy="22" r="3"/><circle cx="50" cy="20" r="3"/>' +
			'<circle cx="60" cy="22" r="3"/><circle cx="70" cy="26" r="3"/>' +
			'<rect x="33" y="44" width="34" height="5" rx="2"/><path d="M35 49h30l3 27H32z"/><rect x="26" y="76" width="48" height="11" rx="4"/>',
		marks: '',
		crop: [20, 15, 60, 60],
		tight: [26, 19, 48, 48],
		front: {
			cx: 50,
			cy: 56.5,
			s: 6.5,
			left: 34.2,
			right: 65.8,
			neck: 67,
			neckLeft: 33,
			neckRight: 67,
			ear: [65.6, 62.5],
			flower: [37, 46.5],
			band: null,
			wreath: 17
		},
		crowned: true
	},
	king: {
		body:
			'<rect x="47" y="9" width="6" height="15" rx="1.5"/><rect x="42" y="12.5" width="16" height="5.5" rx="1.5"/>' +
			'<path d="M32 28C40 24 60 24 68 28L64 44H36z"/><rect x="34" y="44" width="32" height="5" rx="2"/>' +
			'<path d="M35 49h30l3 27H32z"/><rect x="26" y="76" width="48" height="11" rx="4"/>',
		marks: '',
		crop: [20, 9, 60, 60],
		tight: [24, 10, 52, 52],
		front: {
			cx: 50,
			cy: 56.5,
			s: 6.5,
			left: 34.2,
			right: 65.8,
			neck: 67,
			neckLeft: 33,
			neckRight: 67,
			ear: [65.6, 62.5],
			flower: [38, 46.5],
			band: null,
			wreath: 17
		},
		crowned: true
	}
};

/** Whether a prop can be drawn on a piece: hats need a bare head, a wreath and earrings a face. */
export function propFits(prop: FaceProp, piece: FacePiece): boolean {
	const anatomy = ANATOMY[piece];
	switch (prop) {
		case 'beret':
		case 'cap':
			return piece === 'pawn' || piece === 'knight';
		case 'headband':
			return piece === 'knight' || anatomy.front?.band != null;
		case 'earring':
		case 'laurel':
			return piece !== 'knight';
		default:
			return true;
	}
}

export function faceViewBox(piece: FacePiece, detail: FaceDetail = 'full'): string {
	const anatomy = ANATOMY[piece];
	return (detail === 'simple' ? anatomy.tight : anatomy.crop).join(' ');
}

/** Rounds to two decimals, so the markup stays short. */
const r = (v: number) => Math.round(v * 100) / 100;

/** The pen for one detail level: `w` scales a line width, `dot` a small radius. */
interface Pen {
	readonly simple: boolean;
	w(width: number): number;
	dot(radius: number): number;
}

const PENS: Readonly<Record<FaceDetail, Pen>> = {
	full: { simple: false, w: (width) => width, dot: (radius) => radius },
	simple: { simple: true, w: (width) => r(width * 1.5), dot: (radius) => r(radius * 1.25) }
};

const line = (d: string, width: number, pen: Pen) =>
	`<path class="f-ln" d="${d}" stroke-width="${pen.w(width)}"/>`;
const ink = (d: string) => `<path class="f-ink" d="${d}"/>`;
const accent = (d: string) => `<path class="f-ac" d="${d}"/>`;
const dot = (x: number, y: number, radius: number, paint: string) =>
	`<circle class="${paint}" cx="${r(x)}" cy="${r(y)}" r="${r(radius)}"/>`;

/** One eye at (x, y). */
function eye(x: number, y: number, mood: Mood, pen: Pen): string {
	const k = pen.simple ? 1.3 : 1;
	switch (mood) {
		case 'pleased':
			return line(
				`M${r(x - 2.8 * k)} ${r(y + 1)}Q${r(x)} ${r(y - 2.6 * k)} ${r(x + 2.8 * k)} ${r(y + 1)}`,
				2,
				pen
			);
		case 'smug':
			return (
				ink(
					`M${r(x - 2.6 * k)} ${r(y - 0.2)}A${r(2.6 * k)} ${r(2.6 * k)} 0 0 0 ${r(x + 2.6 * k)} ${r(y - 0.2)}Z`
				) + line(`M${r(x - 3.2 * k)} ${r(y - 0.4)}H${r(x + 3.2 * k)}`, 2, pen)
			);
		case 'surprised':
			return dot(x, y, 3.1 * k, 'f-ink') + (pen.simple ? '' : dot(x + 1, y - 1, 0.9, 'f-iv'));
		case 'beaten':
			return line(
				`M${r(x - 2.8 * k)} ${r(y - 0.6)}Q${r(x)} ${r(y + 2.2 * k)} ${r(x + 2.8 * k)} ${r(y - 0.6)}`,
				2,
				pen
			);
		default:
			return `<ellipse class="f-ink" cx="${r(x)}" cy="${r(y)}" rx="${r(2.5 * k)}" ry="${r(3 * k)}"/>`;
	}
}

/** Eyes, brows and mouth on a piece that faces the viewer. */
function frontFeatures({ cx, cy, s }: Front, mood: Mood, pen: Pen): string {
	const brows = (left: string, right: string) => line(left, 1.6, pen) + line(right, 1.6, pen);
	const m = cy + 7;
	let out = eye(cx - s, cy, mood, pen) + eye(cx + s, cy, mood, pen);
	switch (mood) {
		case 'neutral':
			out += line(`M${cx - 3.5} ${m}Q${cx} ${m + 2.4} ${cx + 3.5} ${m}`, 2, pen);
			break;
		case 'pleased':
			out += ink(`M${cx - 4.6} ${r(m - 0.6)}Q${cx} ${r(m + 6.4)} ${cx + 4.6} ${r(m - 0.6)}Z`);
			break;
		case 'smug':
			out +=
				line(
					`M${cx - 3} ${r(m + 0.6)}Q${r(cx + 1.6)} ${r(m + 1.8)} ${r(cx + 4.4)} ${r(m - 1.6)}`,
					2,
					pen
				) +
				brows(
					`M${cx - s - 3} ${cy - 5}L${cx - s + 3} ${r(cy - 4.2)}`,
					`M${cx + s - 3} ${r(cy - 4.2)}L${cx + s + 3} ${cy - 5}`
				);
			break;
		case 'surprised':
			out +=
				`<ellipse class="f-ink" cx="${cx}" cy="${r(m + 1.2)}" rx="2.2" ry="2.9"/>` +
				brows(
					`M${cx - s - 3} ${r(cy - 6.2)}Q${cx - s} ${r(cy - 8.4)} ${cx - s + 3} ${r(cy - 6.2)}`,
					`M${cx + s - 3} ${r(cy - 6.2)}Q${cx + s} ${r(cy - 8.4)} ${cx + s + 3} ${r(cy - 6.2)}`
				);
			break;
		case 'worried':
			out +=
				line(`M${r(cx - 4.6)} ${m + 1}q2.3 -2 4.6 0t4.6 0`, 1.8, pen) +
				brows(
					`M${cx - s - 3} ${r(cy - 4.6)}L${r(cx - s + 2.6)} ${r(cy - 6.6)}`,
					`M${cx + s + 3} ${r(cy - 4.6)}L${r(cx + s - 2.6)} ${r(cy - 6.6)}`
				);
			break;
		case 'beaten':
			out += line(`M${r(cx - 3.8)} ${m + 2}Q${cx} ${r(m - 1.4)} ${r(cx + 3.8)} ${m + 2}`, 2, pen);
			break;
	}
	return out;
}

/** The knight looks left: one eye, a nostril and a mouth at the end of the muzzle. */
function knightFeatures(mood: Mood, pen: Pen): string {
	let out = eye(46, 38, mood, pen) + (pen.simple ? '' : dot(30.5, 48.5, 1.3, 'f-ink'));
	switch (mood) {
		case 'neutral':
			out += line('M28 53.5Q31 54.8 34 53.6', 2, pen);
			break;
		case 'pleased':
			out += ink('M27.6 52.6Q31 57.6 35.2 52.4Z');
			break;
		case 'smug':
			out += line('M28.4 53.8Q32 54.6 35 52.2', 2, pen) + line('M42.4 32.8L49.4 34', 1.6, pen);
			break;
		case 'surprised':
			out +=
				'<ellipse class="f-ink" cx="31.4" cy="54.4" rx="1.9" ry="2.4"/>' +
				line('M42.8 32Q46 29.6 49.2 32', 1.6, pen);
			break;
		case 'worried':
			out +=
				line('M27.8 54.4q1.6 -1.4 3.2 0t3.2 0', 1.7, pen) + line('M42.8 33.2L49 31.2', 1.6, pen);
			break;
		case 'beaten':
			out += line('M28 55Q31 52.6 34 54.6', 2, pen);
			break;
	}
	return out;
}

/** A prop's shapes behind the body, between the body and the features, and in front of all. */
interface Layers {
	readonly back: string;
	readonly under?: string;
	readonly front: string;
}

function frontProp(prop: FaceProp, f: Front, crowned: boolean, pen: Pen): Layers {
	const { cx, cy, s } = f;
	const none = { back: '', front: '' };
	const front = (markup: string): Layers => ({ back: '', front: markup });
	const lens = 4.4;
	switch (prop) {
		case 'roundGlasses':
			return front(
				`<circle class="f-ln" cx="${cx - s}" cy="${cy}" r="${lens}" stroke-width="${pen.w(1.8)}"/>` +
					`<circle class="f-ln" cx="${cx + s}" cy="${cy}" r="${lens}" stroke-width="${pen.w(1.8)}"/>` +
					line(`M${r(cx - s + lens)} ${cy}H${r(cx + s - lens)}`, 1.8, pen)
			);
		case 'squareGlasses': {
			const w = 8.6;
			const h = 7.2;
			const rect = (x: number) =>
				`<rect class="f-ln" x="${r(x - w / 2)}" y="${r(cy - h / 2)}" width="${w}" height="${h}" rx="1.6" stroke-width="${pen.w(1.8)}"/>`;
			const gap = r(cx + s - w / 2) - r(cx - s + w / 2);
			return front(
				rect(cx - s) +
					rect(cx + s) +
					(gap > 0
						? line(`M${r(cx - s + w / 2)} ${r(cy - 0.6)}H${r(cx + s - w / 2)}`, 1.8, pen)
						: '')
			);
		}
		case 'monocle':
			return front(
				`<circle class="f-ln" cx="${cx + s}" cy="${cy}" r="4.8" stroke-width="${pen.w(1.8)}"/>` +
					(pen.simple ? '' : line(`M${r(cx + s + 3)} ${r(cy + 3.8)}q3 5 1 11`, 1.2, pen))
			);
		case 'mustache':
			return front(
				ink(
					`M${cx} ${r(cy + 4.4)}c-2 -1.6 -5.6 -1.4 -7 1.6c2.6 -0.6 4.6 0.6 7 -0.2c2.4 0.8 4.4 -0.4 7 0.2c-1.4 -3 -5 -3.2 -7 -1.6z`
				)
			);
		case 'beard': {
			// Sideburns down to a full chin, under the features so the mouth shows on it.
			const out = s + 5.5;
			const top = cy - 1;
			return {
				back: '',
				front: '',
				under: accent(
					`M${r(cx - out)} ${top}Q${r(cx - out - 0.4)} ${r(cy + 15)} ${cx} ${r(cy + 17.5)}` +
						`Q${r(cx + out + 0.4)} ${r(cy + 15)} ${r(cx + out)} ${top}H${r(cx + out - 2.8)}` +
						`V${r(cy + 2.5)}Q${r(cx + s)} ${r(cy + 5)} ${cx} ${r(cy + 5)}` +
						`Q${r(cx - s)} ${r(cy + 5)} ${r(cx - out + 2.8)} ${r(cy + 2.5)}V${top}Z`
				)
			};
		}
		case 'freckles': {
			if (pen.simple)
				return front(
					dot(cx - s - 1, cy + 4.4, 1.1, 'f-ac') + dot(cx + s + 1, cy + 4.4, 1.1, 'f-ac')
				);
			let out = '';
			for (const side of [-1, 1])
				out +=
					dot(cx + side * (s + 1.6), cy + 4.2, 0.8, 'f-ac') +
					dot(cx + side * (s - 0.6), cy + 4.8, 0.8, 'f-ac') +
					dot(cx + side * (s + 0.4), cy + 3.2, 0.8, 'f-ac');
			return front(out);
		}
		case 'beret':
			return front(
				accent(
					'M33.6 26.2c1.6-8.6 12-12.8 21.4-10.8c7.2 1.6 12.2 6 11.2 11.2c-8-3.2-22.4-4-32.6-0.4z'
				) + dot(52.5, 14.6, 2, 'f-ac')
			);
		case 'cap':
			return front(
				accent('M34.6 28.4C35 20.6 41.8 16.4 50 16.4S65 20.6 65.4 28.4Z') +
					accent('M30.6 29.6Q50 24.4 69.4 29.6Q50 33.6 30.6 29.6Z') +
					dot(50, 16.6, 1.6, 'f-ac')
			);
		case 'headband': {
			const band = f.band;
			if (!band) return none;
			return front(
				`<rect class="f-ac" x="${band.left}" y="${band.y}" width="${r(band.right - band.left)}" height="4.2" rx="1"/>`
			);
		}
		case 'scarf':
			return front(
				`<rect class="f-ac" x="${f.neckLeft}" y="${f.neck}" width="${r(f.neckRight - f.neckLeft)}" height="6.6" rx="3"/>` +
					accent(`M${r(cx + 7)} ${r(f.neck + 4.4)}l3.4 13.6h-6.2l-1.8-12.6z`)
			);
		case 'bowTie': {
			const y = f.neck + 3.2;
			return front(
				accent(`M${cx} ${r(y)}l-7.4 -4.4v8.8zM${cx} ${r(y)}l7.4 -4.4v8.8z`) +
					dot(cx, y, 2.1, 'f-ac')
			);
		}
		case 'headphones': {
			const reach = r((f.right - f.left) / 2 + 1.6);
			const band = `<path class="f-ln" d="M${r(f.left - 1.6)} ${cy}A${reach} ${reach} 0 0 1 ${r(f.right + 1.6)} ${cy}" stroke-width="${pen.w(2.4)}"/>`;
			const cups =
				`<rect class="f-ac" x="${r(f.left - 4)}" y="${cy - 5}" width="5.4" height="10" rx="2"/>` +
				`<rect class="f-ac" x="${r(f.right - 1.4)}" y="${cy - 5}" width="5.4" height="10" rx="2"/>`;
			return crowned ? { back: band, front: cups } : front(band + cups);
		}
		case 'earring': {
			const [x, y] = f.ear;
			return front(
				(pen.simple ? '' : line(`M${x} ${r(y - 2.4)}V${y}`, 1.2, pen)) +
					dot(x, y + 1.6, pen.dot(2.1), 'f-ac')
			);
		}
		case 'flower':
			return front(flower(f.flower[0], f.flower[1]));
		case 'laurel':
			return front(wreath(cx, cy + 2, f.wreath));
	}
}

function flower(x: number, y: number): string {
	let out = '';
	for (let i = 0; i < 5; i++) {
		const a = (i / 5) * 2 * Math.PI - Math.PI / 2;
		out += dot(x + 2.6 * Math.cos(a), y + 2.6 * Math.sin(a), 2, 'f-ac');
	}
	return out + dot(x, y, 1.3, 'f-ink');
}

/** Leaves up both sides of a circle around the face, from the jaw to the temples. */
function wreath(cx: number, cy: number, radius: number): string {
	let out = '';
	for (const side of [-1, 1])
		for (const deg of [62, 88, 114, 140]) {
			const a = (deg * Math.PI) / 180;
			const x = r(cx + side * radius * Math.sin(a));
			const y = r(cy - radius * Math.cos(a));
			const tilt = r(side * (deg - 180 + 24));
			out += `<ellipse class="f-ac" cx="${x}" cy="${y}" rx="2.3" ry="4.6" transform="rotate(${tilt} ${x} ${y})"/>`;
		}
	return out;
}

function knightProp(prop: FaceProp, pen: Pen): string {
	switch (prop) {
		case 'roundGlasses':
			return (
				`<circle class="f-ln" cx="46" cy="38" r="4.6" stroke-width="${pen.w(1.8)}"/>` +
				line('M41.4 38.2H37.4', 1.8, pen) +
				line('M50.6 37.4L57.6 35.8', 1.6, pen)
			);
		case 'squareGlasses':
			return (
				`<rect class="f-ln" x="41.4" y="34.2" width="9.2" height="7.6" rx="1.6" stroke-width="${pen.w(1.8)}"/>` +
				line('M41.4 37.6H37.4', 1.8, pen) +
				line('M50.6 37L57.6 35.4', 1.6, pen)
			);
		case 'monocle':
			return (
				`<circle class="f-ln" cx="46" cy="38" r="4.8" stroke-width="${pen.w(1.8)}"/>` +
				(pen.simple ? '' : line('M49.4 41.6q3 6 1 12', 1.2, pen))
			);
		case 'mustache':
			return ink('M27.4 51.8c1.8-2.2 5-2.4 7.6-0.4c-2.6-0.4-5 0.2-7.6 2z');
		case 'beard':
			return accent('M35.6 56.2Q36.4 63.4 40.6 64.6Q42.6 60.6 44.4 55.4Z');
		case 'freckles':
			return pen.simple
				? dot(37, 46.4, 1.1, 'f-ac')
				: dot(35.6, 46.2, 0.8, 'f-ac') +
						dot(38.2, 47.6, 0.8, 'f-ac') +
						dot(37.6, 44.8, 0.8, 'f-ac');
		case 'beret':
			return (
				accent(
					'M40.6 29.4c1-6.4 9.4-9.4 16.6-6.4c4.2 2 7.2 5.2 6.2 8.4c-7.2-3.2-15.6-4.2-22.8-2z'
				) + dot(52.6, 21.6, 1.7, 'f-ac')
			);
		case 'cap':
			return (
				accent('M42.4 29.6C43.4 22 50 19.8 56 21.4C61.4 23 63.8 27 63.4 30.6Z') +
				accent('M44 28.6L33 33.4Q38.6 34.8 45.6 31.6Z')
			);
		case 'headband':
			return accent('M40 31.2L60.4 28.2l0.9 4.4L41.6 35.4z');
		case 'scarf':
			return accent('M34 64c10 3 24 2 35-4l1 6c-11 6-24 7-36 4z') + accent('M38 68l-3 13h6l2-12z');
		case 'bowTie':
			return accent('M43 64.6l-6.8-4v8zM43 64.6l6.8-4v8z') + dot(43, 64.6, 2, 'f-ac');
		case 'headphones':
			return (
				line('M53.4 34.6Q54 24.4 46 22.6', 2.4, pen) +
				`<rect class="f-ac" x="52" y="34" width="6.6" height="10.4" rx="2.4"/>`
			);
		case 'flower':
			return flower(53.4, 25.6);
		default:
			return '';
	}
}

/**
 * The inner markup of a face's SVG, in the coordinates of `faceViewBox(spec.piece, detail)`.
 * Props that do not fit the piece are left out.
 */
export function faceMarkup(
	spec: FaceSpec,
	mood: Mood = 'neutral',
	detail: FaceDetail = 'full'
): string {
	const pen = PENS[detail];
	const anatomy = ANATOMY[spec.piece];
	const props = FACE_PROPS.filter((p) => spec.props.includes(p) && propFits(p, spec.piece));
	let back = '';
	let under = '';
	let front = '';
	for (const prop of props) {
		if (anatomy.front) {
			const drawn = frontProp(prop, anatomy.front, anatomy.crowned, pen);
			back += drawn.back;
			under += drawn.under ?? '';
			front += drawn.front;
		} else front += knightProp(prop, pen);
	}
	const marks = anatomy.marks ? line(anatomy.marks, 2.2, pen) : '';
	const features = anatomy.front
		? frontFeatures(anatomy.front, mood, pen)
		: knightFeatures(mood, pen);
	return `${back}<g class="f-iv">${anatomy.body}</g>${marks}${under}${features}${front}`;
}
