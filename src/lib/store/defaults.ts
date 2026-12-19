import type { Assists, Settings } from './index.ts';

export const DEFAULT_ASSISTS: Assists = {
	evalBar: false,
	annotations: false,
	undefended: false,
	pinned: false,
	checkable: false,
	trapped: false,
	coach: true,
	hints: true,
	takebacks: true
};

export const DEFAULT_SETTINGS: Settings = {
	updatedAt: 0,
	playerName: 'You',
	face: { piece: 'bishop', hue: 200, prop: null },
	theme: 'system',
	board: 'green',
	pieces: 'staunty',
	coordinates: true,
	showLegalMoves: true,
	highlightLastMove: true,
	animation: 'normal',
	celebrateBrilliant: true,
	premoves: true,
	drawKey: 'alt',
	autoQueen: false,
	confirmResign: true,
	typeMoves: false,
	sound: { enabled: true, volume: 0.7, theme: 'wood' },
	assists: DEFAULT_ASSISTS
};
