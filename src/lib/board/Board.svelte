<script lang="ts">
	import { untrack } from 'svelte';
	import { Chessground } from '@lichess-org/chessground';
	import type { Api } from '@lichess-org/chessground/api';
	import type { Config } from '@lichess-org/chessground/config';
	import type { DrawShape } from '@lichess-org/chessground/draw';
	import type { Key } from '@lichess-org/chessground/types';
	import '@lichess-org/chessground/assets/chessground.base.css';
	import '@lichess-org/chessground/assets/chessground.brown.css';
	import '@lichess-org/chessground/assets/chessground.cburnett.css';
	import { destsOf, isCheck, turnOf } from '#lib/chess/position.ts';
	import type { Color, Fen, Role, SquareName, Uci } from '#lib/chess/types.ts';

	interface Props {
		fen: Fen;
		orientation: Color;
		/** The colour the user moves by hand. Null blocks moves; the other colour's turn takes premoves. */
		movable: Color | 'both' | null;
		lastMove?: readonly [SquareName, SquareName] | null;
		premoves?: boolean;
		/** Arrows, circles and square glyphs drawn by the app, above the user's own drawings. */
		shapes?: readonly DrawShape[];
		/** Extra CSS classes per square, for the analysis overlays. */
		squareClasses?: ReadonlyMap<SquareName, string>;
		animationMs?: number;
		coordinates?: boolean;
		showDests?: boolean;
		/** Asked when a pawn reaches the last rank. Null cancels the move. */
		choosePromotion?: (to: SquareName, color: Color) => Promise<Role | null>;
		onmove?: (uci: Uci) => void;
	}

	let {
		fen,
		orientation,
		movable,
		lastMove = null,
		premoves = true,
		shapes = [],
		squareClasses = new Map(),
		animationMs = 200,
		coordinates = true,
		showDests = true,
		choosePromotion = async () => 'queen',
		onmove
	}: Props = $props();

	let el: HTMLDivElement;
	let api: Api | undefined;

	const PROMOTION_CHAR: Partial<Record<Role, string>> = {
		queen: 'q',
		rook: 'r',
		bishop: 'b',
		knight: 'n'
	};

	function config(): Config {
		const turn = turnOf(fen);
		const canMove = movable === 'both' || movable === turn;
		return {
			fen,
			orientation,
			turnColor: turn,
			lastMove: lastMove ? [...lastMove] : undefined,
			check: isCheck(fen),
			coordinates,
			animation: { enabled: animationMs > 0, duration: animationMs },
			movable: {
				free: false,
				color: movable ?? undefined,
				dests: canMove ? destsOf(fen) : new Map(),
				showDests,
				rookCastle: false
			},
			premovable: { enabled: premoves && movable !== null && movable !== 'both' },
			highlight: {
				lastMove: true,
				check: true,
				custom: new Map(squareClasses) as Map<Key, string>
			},
			drawable: { autoShapes: [...shapes] }
		};
	}

	async function afterMove(orig: Key, dest: Key) {
		const piece = api?.state.pieces.get(dest);
		const promotes = piece?.role === 'pawn' && (dest[1] === '1' || dest[1] === '8');
		if (!promotes) return onmove?.(`${orig}${dest}` as Uci);
		const role = await choosePromotion(dest as SquareName, piece.color);
		if (!role) return api?.set(config());
		onmove?.(`${orig}${dest}${PROMOTION_CHAR[role]}` as Uci);
	}

	$effect(() => {
		const board = untrack(() => {
			const initial = config();
			return Chessground(el, {
				...initial,
				disableContextMenu: true,
				movable: { ...initial.movable, events: { after: afterMove } }
			});
		});
		api = board;
		return () => {
			board.destroy();
			api = undefined;
		};
	});

	$effect(() => {
		const next = config();
		if (!api) return;
		api.set(next);
		if (next.movable?.color === next.turnColor) api.playPremove();
	});
</script>

<div class="board" bind:this={el}></div>

<style>
	.board {
		width: 100%;
		aspect-ratio: 1;
		touch-action: none;
	}
</style>
