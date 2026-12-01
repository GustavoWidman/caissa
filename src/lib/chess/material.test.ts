import { parseSquare } from 'chessops/util';
import { describe, expect, it } from 'vitest';
import { attackersOf, attackersWithXrays, materialBalance, see } from './material.ts';
import { parseFenText, positionOf } from './position.ts';
import type { SquareName } from './types.ts';

const board = (text: string) => positionOf(parseFenText(text)!).board;
const sq = (name: SquareName) => parseSquare(name);
const names = (set: Iterable<number>) =>
	[...set].map((s) => 'abcdefgh'[s & 7]! + ((s >> 3) + 1)).sort();

describe('static exchange evaluation', () => {
	it('loses a knight for a pawn defended by a pawn', () => {
		const b = board('4k3/8/3p4/4p3/8/5N2/8/4K3 w - - 0 1');
		expect(see(b, { from: sq('f3'), to: sq('e5') })).toBe(-2);
	});

	it('wins a pawn when a rook battery outnumbers the defender', () => {
		const b = board('3rk3/8/8/3p4/8/8/3R4/3RK3 w - - 0 1');
		expect(see(b, { from: sq('d2'), to: sq('d5') })).toBe(1);
	});

	it('loses the rook when the pawn has one more defender', () => {
		const b = board('3rk3/8/8/3p4/8/8/8/3RK3 w - - 0 1');
		expect(see(b, { from: sq('d1'), to: sq('d5') })).toBe(-4);
	});

	it('wins a free piece outright', () => {
		const b = board('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1');
		expect(see(b, { from: sq('d1'), to: sq('d5') })).toBe(3);
	});

	it('does not let the king recapture into a defended square', () => {
		const b = board('8/8/8/4k3/3p4/2N5/1B6/4K3 w - - 0 1');
		expect(see(b, { from: sq('c3'), to: sq('d4') })).toBe(1);
	});

	it('does not let a piece pinned to its king recapture', () => {
		const b = board('4k3/8/5n2/8/1b2P3/2N5/8/4K3 b - - 0 1');
		expect(see(b, { from: sq('f6'), to: sq('e4') })).toBe(1);
	});

	it('lets a pinned piece recapture along the line of the pin', () => {
		const b = board('q3r1k1/8/8/8/4P3/8/4R3/4K3 b - - 0 1');
		expect(see(b, { from: sq('a8'), to: sq('e4') })).toBe(-3);
	});
});

describe('attackers', () => {
	it('sees only the front rook of a battery directly', () => {
		const b = board('3rk3/8/8/3p4/8/8/3R4/3RK3 w - - 0 1');
		expect(names(attackersOf(b, sq('d5'), 'white'))).toEqual(['d2']);
	});

	it('sees the rear rook through the front one', () => {
		const b = board('3rk3/8/8/3p4/8/8/3R4/3RK3 w - - 0 1');
		expect(names(attackersWithXrays(b, sq('d5'), 'white'))).toEqual(['d1', 'd2']);
		expect(names(attackersWithXrays(b, sq('d5'), 'black'))).toEqual(['d8']);
	});
});

describe('material', () => {
	it('counts the balance from either side', () => {
		const b = board('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1');
		expect(materialBalance(b, 'white')).toBe(2);
		expect(materialBalance(b, 'black')).toBe(-2);
	});
});
