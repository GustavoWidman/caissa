/**
 * When a player may claim a game the other side has stopped playing. Each side times its own
 * moves, so this device never ends the game on the other side's clock by itself: it offers a
 * claim instead.
 */

/** How far past zero the other side's clock must run here before a claim on time. */
export const FLAG_GRACE_MS = 2_000;
/** How long the other side must have been away through their own turn before a claim. */
export const ABANDON_MS = 60_000;
/**
 * How much of a turn the network may take, there and back, beyond the time the mover reports
 * for it, before either side stops believing the report: room for a socket that stalls for
 * several seconds without dropping. Each side measures a turn of the other's from when it sent
 * the move that began it, so time the other side spends sitting on that move counts too.
 */
export const SLACK_MS = 6_000;
/** How long a proposal may wait for the host's answer while the two can hear each other. */
export const ANSWER_MS = 30_000;
/** How often a page in a game notes that it is still open, for the absences it counts later. */
export const ALIVE_MS = 10_000;

/**
 * Whether the other side's clock, as this device runs it, is far enough past zero to claim.
 * The grace covers the network: this device starts their clock when it sends its move, and
 * they start it when the move arrives.
 */
export function canClaimFlag(remainingMs: number | null, graceMs = FLAG_GRACE_MS): boolean {
	return remainingMs !== null && remainingMs <= -graceMs;
}

/** How long the other side has been away during their current turn. */
export function awayOnTurnMs(awaySince: number | null, turnStartedAt: number, now: number): number {
	return awaySince === null ? 0 : Math.max(0, now - Math.max(awaySince, turnStartedAt));
}

export function canClaimAbandon(
	awaySince: number | null,
	turnStartedAt: number,
	now: number,
	limitMs = ABANDON_MS
): boolean {
	return awayOnTurnMs(awaySince, turnStartedAt, now) >= limitMs;
}
