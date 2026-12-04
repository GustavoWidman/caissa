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

/** The score as the eval bar prints it: `1.3`, `M3`, or `1-0` on the board's mate. */
export function formatScore(score: Score): string {
	if (score.kind === 'mate')
		return score.moves === 0 ? (score.winner === 'white' ? '1-0' : '0-1') : `M${score.moves}`;
	const pawns = Math.abs(score.cp) / 100;
	return pawns >= 10 ? pawns.toFixed(0) : pawns.toFixed(1);
}

/**
 * White's lead, signed with a minus when Black leads by an amount the label shows: a lead that
 * rounds to nothing reads 0.0, and a finished game reads its result.
 */
export function formatLead(score: Score): string {
	const text = formatScore(score);
	const blackLeads =
		score.kind === 'mate' ? score.moves > 0 && score.winner === 'black' : score.cp < 0;
	return blackLeads && /[1-9]/.test(text) ? `−${text}` : text;
}
