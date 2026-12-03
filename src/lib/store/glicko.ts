/**
 * Glicko-2, after Glickman's "Example of the Glicko-2 system", one game per rating period: a
 * rating changes after every game, as on lichess.
 */

export const START_RATING = 1500;
export const START_DEVIATION = 350;
const START_VOLATILITY = 0.06;
const TAU = 0.5;
const SCALE = 173.7178;
const EPSILON = 1e-6;

/** A rating on the Glicko-2 scale. */
export interface Glicko {
	readonly mu: number;
	readonly phi: number;
	readonly sigma: number;
}

export const START: Glicko = { mu: 0, phi: START_DEVIATION / SCALE, sigma: START_VOLATILITY };

export const ratingOf = (g: Glicko): number => START_RATING + SCALE * g.mu;
export const deviationOf = (g: Glicko): number => SCALE * g.phi;

/**
 * The rating after one game against an opponent of `rating` and `deviation`, scored 1 for a
 * win, 0.5 for a draw and 0 for a loss.
 */
export function rate(g: Glicko, rating: number, deviation: number, score: number): Glicko {
	const muOpp = (rating - START_RATING) / SCALE;
	const phiOpp = deviation / SCALE;
	const gOpp = 1 / Math.sqrt(1 + (3 * phiOpp * phiOpp) / (Math.PI * Math.PI));
	const expected = 1 / (1 + Math.exp(-gOpp * (g.mu - muOpp)));
	const v = 1 / (gOpp * gOpp * expected * (1 - expected));
	const delta = v * gOpp * (score - expected);
	const sigma = nextVolatility(delta, g.phi, v, g.sigma);
	const phiStar = Math.sqrt(g.phi * g.phi + sigma * sigma);
	const phi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
	return { mu: g.mu + phi * phi * gOpp * (score - expected), phi, sigma };
}

/** Step 5 of Glickman's Glicko-2 paper: the Illinois algorithm on f(x) = 0. */
function nextVolatility(delta: number, phi: number, v: number, sigma: number): number {
	const a = Math.log(sigma * sigma);
	const f = (x: number) => {
		const ex = Math.exp(x);
		const d = phi * phi + v + ex;
		return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (TAU * TAU);
	};
	let A = a;
	let B: number;
	if (delta * delta > phi * phi + v) {
		B = Math.log(delta * delta - phi * phi - v);
	} else {
		let k = 1;
		while (f(a - k * TAU) < 0) k++;
		B = a - k * TAU;
	}
	let fA = f(A);
	let fB = f(B);
	while (Math.abs(B - A) > EPSILON) {
		const C = A + ((A - B) * fA) / (fB - fA);
		const fC = f(C);
		if (fC * fB <= 0) {
			A = B;
			fA = fB;
		} else {
			fA /= 2;
		}
		B = C;
		fB = fC;
	}
	return Math.exp(A / 2);
}
