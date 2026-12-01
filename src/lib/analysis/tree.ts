import { play, sanOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';

/** A node's id is the path of moves from the root, so the same line always gets the same id. */
export type NodeId = string & { readonly __brand: 'NodeId' };

export const ROOT = '' as NodeId;

export interface TreeMove {
	readonly uci: Uci;
	readonly san: string;
	readonly parent: NodeId;
}

export interface TreeNode {
	readonly id: NodeId;
	readonly fen: Fen;
	/** Null at the root. */
	readonly move: TreeMove | null;
	/** Main continuation first, then the variations. */
	readonly children: readonly NodeId[];
}

/** An analysis tree. Every operation returns a new tree and leaves the old one as it was. */
export interface MoveTree {
	readonly nodes: ReadonlyMap<NodeId, TreeNode>;
}

const childId = (parent: NodeId, uci: Uci) => (parent ? `${parent} ${uci}` : uci) as NodeId;

export function nodeOf(tree: MoveTree, id: NodeId): TreeNode {
	const node = tree.nodes.get(id);
	if (!node) throw new Error(`no node ${id}`);
	return node;
}

export const rootOf = (tree: MoveTree) => nodeOf(tree, ROOT);

/** A tree of one line: the start position and `moves` as the mainline. */
export function treeFrom(startFen: Fen, moves: readonly Uci[] = []): MoveTree {
	let tree: MoveTree = {
		nodes: new Map([[ROOT, { id: ROOT, fen: startFen, move: null, children: [] }]])
	};
	let at = ROOT;
	for (const uci of moves) ({ tree, id: at } = addMove(tree, at, uci));
	return tree;
}

/**
 * Plays `uci` from the node `at`. An existing child with that move is reused; a new one goes
 * after the others, so playing from an earlier position starts a variation.
 */
export function addMove(tree: MoveTree, at: NodeId, uci: Uci): { tree: MoveTree; id: NodeId } {
	const parent = nodeOf(tree, at);
	const id = childId(at, uci);
	if (tree.nodes.has(id)) return { tree, id };
	const node: TreeNode = {
		id,
		fen: play(parent.fen, uci),
		move: { uci, san: sanOf(parent.fen, uci), parent: at },
		children: []
	};
	const nodes = new Map(tree.nodes);
	nodes.set(at, { ...parent, children: [...parent.children, id] });
	nodes.set(id, node);
	return { tree: { nodes }, id };
}

/** The nodes from the root to `id`, both included. */
export function pathTo(tree: MoveTree, id: NodeId): TreeNode[] {
	const path: TreeNode[] = [];
	for (let node: TreeNode | undefined = nodeOf(tree, id); node;) {
		path.unshift(node);
		node = node.move ? nodeOf(tree, node.move.parent) : undefined;
	}
	return path;
}

/** The node `id` and its main continuation to the end of the line. */
export function lineFrom(tree: MoveTree, id: NodeId): TreeNode[] {
	const line = [nodeOf(tree, id)];
	for (let next = line[0]!.children[0]; next; next = nodeOf(tree, next).children[0])
		line.push(nodeOf(tree, next));
	return line;
}

/** Whether every move from the root to `id` is a main continuation. */
export function isMainline(tree: MoveTree, id: NodeId): boolean {
	return pathTo(tree, id).every(
		(node) => !node.move || nodeOf(tree, node.move.parent).children[0] === node.id
	);
}

/**
 * Moves the variation that holds `id` one level up: the nearest branch on its path that is
 * not its parent's main continuation becomes the main one.
 */
export function promote(tree: MoveTree, id: NodeId): MoveTree {
	const branch = pathTo(tree, id)
		.reverse()
		.find((node) => node.move && nodeOf(tree, node.move.parent).children[0] !== node.id);
	if (!branch?.move) return tree;
	const parent = nodeOf(tree, branch.move.parent);
	const nodes = new Map(tree.nodes);
	nodes.set(parent.id, {
		...parent,
		children: [branch.id, ...parent.children.filter((c) => c !== branch.id)]
	});
	return { nodes };
}

/** Removes `id` and everything after it. The root stays. */
export function deleteNode(tree: MoveTree, id: NodeId): MoveTree {
	const node = nodeOf(tree, id);
	if (!node.move) return tree;
	const nodes = new Map(tree.nodes);
	const parent = nodeOf(tree, node.move.parent);
	nodes.set(parent.id, { ...parent, children: parent.children.filter((c) => c !== id) });
	const drop = (gone: TreeNode) => {
		nodes.delete(gone.id);
		for (const child of gone.children) drop(nodeOf(tree, child));
	};
	drop(node);
	return { nodes };
}

/** One move in the written tree, with the variations that branch off right after it. */
export interface WrittenMove {
	readonly node: TreeNode;
	/** `12.` or `12…` when the move needs its number, empty otherwise. */
	readonly number: string;
	readonly variations: readonly (readonly WrittenMove[])[];
}

/**
 * The tree as it is written: the mainline, with each variation after the main move it
 * replaces. A move gets its number when White plays it, or when it starts a line or follows
 * a variation.
 */
export function writeTree(tree: MoveTree): WrittenMove[] {
	const root = rootOf(tree);
	return root.children[0] ? writeLine(tree, root.children[0], root.children.slice(1)) : [];
}

function writeLine(tree: MoveTree, first: NodeId, siblings: readonly NodeId[]): WrittenMove[] {
	const out: WrittenMove[] = [];
	let numbered = true;
	let alternatives = siblings;
	for (let id: NodeId | undefined = first; id;) {
		const node = nodeOf(tree, id);
		const [, turn, , , , full] = nodeOf(tree, node.move!.parent).fen.split(' ');
		const white = turn === 'w';
		const variations = alternatives.map((alt) => writeLine(tree, alt, []));
		out.push({ node, number: white ? `${full}.` : numbered ? `${full}…` : '', variations });
		numbered = variations.length > 0;
		alternatives = node.children.slice(1);
		id = node.children[0];
	}
	return out;
}
