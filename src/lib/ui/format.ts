import type { Score } from '#lib/chess/types.ts';

/** `h:mm:ss` from an hour, `m:ss` below it, and `0:ss.t` under ten seconds. */
export function formatClock(ms: number): string {
	const t = Math.max(0, ms);
	const s = Math.floor(t / 1000);
	const pad = (n: number) => String(n).padStart(2, '0');
	if (t < 10_000) return `0:${pad(s)}.${Math.floor((t % 1000) / 100)}`;
	if (s >= 3600) return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
	return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

/** White's share of the eval bar, from 0 to 1, on the same curve as winning chances. */
export function whiteShare(score: Score): number {
	if (score.kind === 'mate') return score.winner === 'white' ? 1 : 0;
	return 1 / (1 + Math.exp(-0.00368208 * score.cp));
}

/** The score as the eval bar prints it: `1.3`, `M3`, or `1-0` on the board's mate. */
export function formatScore(score: Score): string {
	if (score.kind === 'mate')
		return score.moves === 0 ? (score.winner === 'white' ? '1-0' : '0-1') : `M${score.moves}`;
	const pawns = Math.abs(score.cp) / 100;
	return pawns >= 10 ? pawns.toFixed(0) : pawns.toFixed(1);
}
