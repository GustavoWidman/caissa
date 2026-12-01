import type { DrawBrushes } from '@lichess-org/chessground/draw';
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

const brush = (key: string, color: string, opacity = 1, lineWidth = 10) => ({
	key,
	color,
	opacity,
	lineWidth
});

/** The colours of the analysis marks drawn as shapes: pin lines and markers, the lock, checks. */
export const MARK_COLORS = {
	pin: '#5a86d6',
	trapped: '#9a68d4',
	check: '#e0574a'
} as const;

/** Arrow and circle colours. Right-drag draws green, with shift red, with alt blue, with both yellow. */
export const BRUSHES: DrawBrushes = {
	green: brush('g', '#f0a52a', 0.85),
	red: brush('r', '#e0483c', 0.85),
	blue: brush('b', '#4a8fd8', 0.85),
	yellow: brush('y', '#86c045', 0.85),
	pin: brush('pin', MARK_COLORS.pin, 0.6, 4),
	check: brush('chk', MARK_COLORS.check, 0.4, 4),
	best: brush('best', '#6fae3f', 0.85),
	played: brush('played', '#e9a23b', 0.75),
	threat: brush('threat', '#e0483c', 0.8),
	idea: brush('idea', '#4a8fd8', 0.75)
};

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

/** An 8×8 checkerboard as an SVG data URI, a8 light. */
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
			vars.push(`--piece-${color}-${role}:url("${pieceUrl(pieces, color, role)}")`);
	return vars.join(';');
}
