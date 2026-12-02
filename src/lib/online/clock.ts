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
