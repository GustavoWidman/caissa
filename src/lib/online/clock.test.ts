import { describe, expect, it } from 'vitest';
import { ABANDON_MS, FLAG_GRACE_MS, awayOnTurnMs, canClaimAbandon, canClaimFlag } from './clock.ts';

describe('claims', () => {
	it('allow a claim on time only once the clock is past zero by the grace', () => {
		expect(canClaimFlag(null)).toBe(false);
		expect(canClaimFlag(500)).toBe(false);
		expect(canClaimFlag(0)).toBe(false);
		expect(canClaimFlag(-FLAG_GRACE_MS + 1)).toBe(false);
		expect(canClaimFlag(-FLAG_GRACE_MS)).toBe(true);
		expect(canClaimFlag(-50, 50)).toBe(true);
	});

	it('count only the time away during the current turn', () => {
		expect(awayOnTurnMs(null, 0, 100_000)).toBe(0);
		// Away since before the turn started: the turn's own length counts.
		expect(awayOnTurnMs(1_000, 10_000, 40_000)).toBe(30_000);
		// Left in the middle of the turn.
		expect(awayOnTurnMs(25_000, 10_000, 40_000)).toBe(15_000);
	});

	it('allow an abandonment claim after a minute away on their turn', () => {
		expect(canClaimAbandon(0, 0, ABANDON_MS - 1)).toBe(false);
		expect(canClaimAbandon(0, 0, ABANDON_MS)).toBe(true);
		expect(canClaimAbandon(null, 0, 10 * ABANDON_MS)).toBe(false);
		expect(canClaimAbandon(0, 50_000, 50_000 + ABANDON_MS - 1)).toBe(false);
	});
});
