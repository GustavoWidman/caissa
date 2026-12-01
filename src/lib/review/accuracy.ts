import type { Color } from '#lib/chess/types.ts';

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Accuracy of one move from the drop in the mover's win percentage, on the lichess curve. */
export function moveAccuracy(winDrop: number): number {
	return clamp(103.1668 * Math.exp(-0.04354 * Math.max(0, winDrop)) - 3.1669, 0, 100);
}

function deviation(values: readonly number[]): number {
	const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
	return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

/**
 * One side's game accuracy, as lichess computes it: the mean of a mean weighted by how
 * volatile the game was around each move and a harmonic mean that punishes bad moves.
 * `winPercents` holds White's win percentage for every position, the start included.
 */
export function gameAccuracy(
	color: Color,
	plies: readonly { readonly color: Color; readonly accuracy: number }[],
	winPercents: readonly number[]
): number {
	const size = clamp(Math.floor(plies.length / 10), 2, 8);
	const sliding = Array.from({ length: Math.max(1, winPercents.length - size + 1) }, (_, i) =>
		winPercents.slice(i, i + size)
	);
	const windows = [...Array<number[]>(size - 2).fill(sliding[0]!), ...sliding];
	const own = plies
		.map((ply, i) => ({
			accuracy: ply.accuracy,
			weight: clamp(deviation(windows[Math.min(i, windows.length - 1)]!), 0.5, 12),
			color: ply.color
		}))
		.filter((ply) => ply.color === color);
	if (!own.length) return 0;
	const weight = own.reduce((sum, ply) => sum + ply.weight, 0);
	const weighted = own.reduce((sum, ply) => sum + ply.accuracy * ply.weight, 0) / weight;
	// A floor of 1 keeps a single zero from erasing the harmonic mean.
	const harmonic = own.length / own.reduce((sum, ply) => sum + 1 / Math.max(1, ply.accuracy), 0);
	return (weighted + harmonic) / 2;
}

/** Game accuracy against the rating it suggests: a rough estimate, not a measured fit. */
const PERFORMANCE: readonly (readonly [number, number])[] = [
	[0, 100],
	[40, 400],
	[50, 600],
	[60, 900],
	[70, 1200],
	[80, 1600],
	[85, 1850],
	[90, 2150],
	[95, 2500],
	[100, 2900]
];

/** An estimated rating for a game played at `accuracy`, rising with it. */
export function performanceOf(accuracy: number): number {
	const clamped = clamp(accuracy, 0, 100);
	const upper = PERFORMANCE.findIndex(([at]) => at >= clamped);
	if (upper <= 0) return PERFORMANCE[0]![1];
	const [a0, r0] = PERFORMANCE[upper - 1]!;
	const [a1, r1] = PERFORMANCE[upper]!;
	return Math.round(r0 + ((clamped - a0) / (a1 - a0)) * (r1 - r0));
}
