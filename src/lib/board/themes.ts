import { SvelteMap } from 'svelte/reactivity';
import { asset } from '$app/paths';
import type { Color, Role } from '#lib/chess/types.ts';
import type { BoardThemeId, PieceSetId } from '#lib/store/index.ts';

export interface BoardTheme {
	readonly name: string;
	readonly light: string;
	readonly dark: string;
}

export const BOARD_THEMES: Readonly<Record<BoardThemeId, BoardTheme>> = {
	green: { name: 'Green', light: '#eaecd2', dark: '#6f9650' },
	brown: { name: 'Brown', light: '#eed9b6', dark: '#b1845f' },
	blue: { name: 'Blue', light: '#dde5eb', dark: '#7c9bb2' },
	slate: { name: 'Slate', light: '#cdd2d9', dark: '#68727f' },
	walnut: { name: 'Walnut', light: '#e2c49a', dark: '#875a3c' }
};

/** The disc colours of the analysis badges. */
export const MARK_COLORS = {
	undefended: '#e9a227',
	hanging: '#e0483c',
	checkable: '#d1453b',
	pinned: '#4f86d9',
	trapped: '#9a68d4'
} as const;

export const PIECE_SETS: Readonly<Record<PieceSetId, { readonly name: string }>> = {
	staunty: { name: 'Staunty' },
	tatiana: { name: 'Tatiana' },
	gioco: { name: 'Gioco' },
	cardinal: { name: 'Cardinal' },
	maestro: { name: 'Maestro' },
	cburnett: { name: 'Classic' }
};

const ROLE_LETTER = {
	king: 'K',
	queen: 'Q',
	rook: 'R',
	bishop: 'B',
	knight: 'N',
	pawn: 'P'
} as const satisfies Record<Role, string>;

export function pieceUrl(set: PieceSetId, color: Color, role: Role): string {
	return asset(`pieces/${set}/${color === 'white' ? 'w' : 'b'}${ROLE_LETTER[role]}.svg`);
}

function boardImage({ light, dark }: BoardTheme): string {
	let darks = '';
	for (let y = 0; y < 8; y++)
		for (let x = (y + 1) % 2; x < 8; x += 2) darks += `M${x} ${y}h1v1h-1z`;
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges">` +
		`<rect width="8" height="8" fill="${light}"/><path d="${darks}" fill="${dark}"/></svg>`;
	return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const ROLES: readonly Role[] = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];

/** The piece sets loaded so far, holding their images so they stay in the image cache. */
const loaded = new Map<PieceSetId, Promise<readonly HTMLImageElement[]>>();

/**
 * The images of each loaded set as object URLs, by `<color>-<role>`, which a board draws its
 * pieces with. The files are served to be revalidated on every use, and Safari does so for each
 * new background, through the service worker, which can take most of a second while the board
 * shows empty squares; an object URL is always at hand.
 */
const held = new SvelteMap<PieceSetId, Readonly<Record<string, string>>>();

/**
 * Fetches and decodes every image of a piece set, once, and holds it for the boards. A board
 * switched to the set after this resolves draws its new pieces in the next frame, where one
 * switched before would draw empty squares until each image arrived. An image that fails to load
 * does not hold the others up: the board then draws it from its file.
 */
export async function loadPieceSet(set: PieceSetId): Promise<void> {
	let images = loaded.get(set);
	if (!images) {
		const urls: Record<string, string> = {};
		images = Promise.all(
			(['white', 'black'] as const).flatMap((color) =>
				ROLES.map(async (role) => {
					const image = new Image();
					try {
						const file = await fetch(pieceUrl(set, color, role));
						if (!file.ok) throw new Error(file.statusText);
						image.src = urls[`${color}-${role}`] = URL.createObjectURL(await file.blob());
						await image.decode();
					} catch {
						delete urls[`${color}-${role}`];
					}
					return image;
				})
			)
		).then((images) => {
			held.set(set, urls);
			return images;
		});
		loaded.set(set, images);
	}
	await images;
}

/**
 * Custom properties that dress a board: the square colours and image, and one
 * `--piece-<color>-<role>` image per piece, read by board.css.
 */
export function boardStyle(theme: BoardThemeId, pieces: PieceSetId): string {
	const t = BOARD_THEMES[theme];
	const vars = [
		`--board-light:${t.light}`,
		`--board-dark:${t.dark}`,
		`--board-image:${boardImage(t)}`
	];
	for (const color of ['white', 'black'] as const)
		for (const role of ROLES)
			vars.push(
				`--piece-${color}-${role}:url("${held.get(pieces)?.[`${color}-${role}`] ?? pieceUrl(pieces, color, role)}")`
			);
	return vars.join(';');
}
