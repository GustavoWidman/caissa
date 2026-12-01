import { describe, expect, it } from 'vitest';
import { START_FEN } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import {
	ROOT,
	addMove,
	deleteNode,
	isMainline,
	lineFrom,
	nodeOf,
	pathTo,
	promote,
	treeFrom,
	writeTree,
	type MoveTree,
	type NodeId,
	type WrittenMove
} from './tree.ts';

const ucis = (text: string) => text.split(' ') as Uci[];
const id = (text: string) => text as NodeId;

/** The written tree as text: `1. e4 e5 (1… c5 2. Nf3) 2. Nf3`. */
function text(moves: readonly WrittenMove[]): string {
	return moves
		.map((m) =>
			[
				`${m.number ? `${m.number} ` : ''}${m.node.move!.san}`,
				...m.variations.map((v) => `(${text(v)})`)
			].join(' ')
		)
		.join(' ');
}

const GAME = treeFrom(START_FEN, ucis('e2e4 e7e5 g1f3 b8c6'));

describe('move tree', () => {
	it('builds the mainline from a game', () => {
		expect(lineFrom(GAME, ROOT).map((n) => n.move?.san ?? '·')).toEqual([
			'·',
			'e4',
			'e5',
			'Nf3',
			'Nc6'
		]);
		expect(text(writeTree(GAME))).toBe('1. e4 e5 2. Nf3 Nc6');
	});

	it('starts a variation from an earlier position and reuses moves already there', () => {
		const { tree, id: c5 } = addMove(GAME, id('e2e4'), 'c7c5' as Uci);
		expect(addMove(tree, id('e2e4'), 'c7c5' as Uci).tree).toBe(tree);
		const { tree: deeper } = addMove(tree, c5, 'g1f3' as Uci);
		expect(text(writeTree(deeper))).toBe('1. e4 e5 (1… c5 2. Nf3) 2. Nf3 Nc6');
		expect(isMainline(deeper, id('e2e4 c7c5 g1f3'))).toBe(false);
		expect(pathTo(deeper, id('e2e4 c7c5 g1f3')).map((n) => n.id)).toEqual([
			ROOT,
			'e2e4',
			'e2e4 c7c5',
			'e2e4 c7c5 g1f3'
		]);
	});

	it('numbers a Black move that follows a variation', () => {
		const { tree } = addMove(GAME, id('e2e4 e7e5'), 'f2f4' as Uci);
		expect(text(writeTree(tree))).toBe('1. e4 e5 2. Nf3 (2. f4) 2… Nc6');
	});

	it('promotes a variation one level and deletes a line', () => {
		let tree: MoveTree = addMove(GAME, id('e2e4'), 'c7c5' as Uci).tree;
		tree = addMove(tree, id('e2e4 c7c5'), 'g1f3' as Uci).tree;
		const promoted = promote(tree, id('e2e4 c7c5 g1f3'));
		expect(text(writeTree(promoted))).toBe('1. e4 c5 (1… e5 2. Nf3 Nc6) 2. Nf3');
		expect(isMainline(promoted, id('e2e4 c7c5 g1f3'))).toBe(true);
		expect(promote(promoted, id('e2e4 c7c5'))).toBe(promoted);

		const deleted = deleteNode(promoted, id('e2e4 e7e5'));
		expect(text(writeTree(deleted))).toBe('1. e4 c5 2. Nf3');
		expect(deleted.nodes.has(id('e2e4 e7e5 g1f3'))).toBe(false);
		expect(nodeOf(deleted, id('e2e4')).children).toEqual(['e2e4 c7c5']);
	});
});
