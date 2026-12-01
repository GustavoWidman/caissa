import { toPgn } from '#lib/chess/pgn.ts';
import type { GameRecord } from '#lib/store/index.ts';

/** Saves text as a file through the browser's download. */
export function downloadText(name: string, text: string, type = 'text/plain'): void {
	const a = document.createElement('a');
	a.href = URL.createObjectURL(new Blob([text], { type }));
	a.download = name;
	a.click();
	URL.revokeObjectURL(a.href);
}

/** A file name such as `caissa-2026-11-03-you-vs-bram.pgn`. */
export function pgnFileName(game: GameRecord): string {
	const slug = (name: string) =>
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '');
	const date = new Date(game.createdAt).toISOString().slice(0, 10);
	return `caissa-${date}-${slug(game.white.name)}-vs-${slug(game.black.name)}.pgn`;
}

export function downloadPgn(game: GameRecord): void {
	downloadText(pgnFileName(game), toPgn(game), 'application/x-chess-pgn');
}
