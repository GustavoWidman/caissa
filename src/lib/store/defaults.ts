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
	theme: 'system',
	board: 'green',
	pieces: 'cburnett',
	coordinates: true,
	showLegalMoves: true,
	highlightLastMove: true,
	animation: 'normal',
	premoves: true,
	autoQueen: false,
	confirmResign: true,
	sound: { enabled: true, volume: 0.7 },
	assists: DEFAULT_ASSISTS
};
