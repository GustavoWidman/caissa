<script lang="ts" module>
	import type { Settings } from '#lib/store/index.ts';

	export const ANIMATION_MS: Readonly<Record<Settings['animation'], number>> = {
		off: 0,
		fast: 120,
		normal: 220,
		slow: 380
	};
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { Chessground } from '@lichess-org/chessground';
	import type { Api } from '@lichess-org/chessground/api';
	import type { Config } from '@lichess-org/chessground/config';
	import type { DrawShape } from '@lichess-org/chessground/draw';
	import type { Key } from '@lichess-org/chessground/types';
	import '@lichess-org/chessground/assets/chessground.base.css';
	import './board.css';
	import { destsOf, isCheck, turnOf } from '#lib/chess/position.ts';
	import type { Color, Fen, Role, SquareName, Uci } from '#lib/chess/types.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';
	import Promotion from './Promotion.svelte';
	import { arrowPath } from './arrows.ts';
	import { boardStyle } from './themes.ts';

	interface Props {
		fen: Fen;
		orientation: Color;
		/** The colour the user moves by hand. Null blocks moves; the other colour's turn takes premoves. */
		movable: Color | 'both' | null;
		lastMove?: readonly [SquareName, SquareName] | null;
		/** Tints the last move's squares in this class's colour instead of the plain highlight. */
		lastMoveClass?: MoveClass | null;
		/** Defaults to the premoves setting. */
		premoves?: boolean;
		/**
		 * Shapes drawn by the app: an arrow for each shape with a dest, a square highlight for each
		 * with only an orig, and custom SVG such as badges as given. All sit under the user's arrows.
		 */
		shapes?: readonly DrawShape[];
		/** Defaults to the animation setting; zero when the OS asks for reduced motion. */
		animationMs?: number;
		/** Defaults to the coordinates setting. */
		coordinates?: boolean;
		/** Defaults to the legal moves setting. */
		showDests?: boolean;
		/**
		 * Asked when a pawn reaches the last rank. Null cancels the move. Defaults to a picker
		 * over the board. Skipped for a queen when the auto-queen setting is on.
		 */
		choosePromotion?: (to: SquareName, color: Color) => Promise<Role | null>;
		/** Taps draw instead of moving: one square then another for an arrow, the same square twice for a circle. */
		drawMode?: boolean;
		onmove?: (uci: Uci) => void;
	}

	const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)');

	let {
		fen,
		orientation,
		movable,
		lastMove = null,
		lastMoveClass = null,
		premoves: premovesProp,
		shapes = [],
		animationMs: animationProp,
		coordinates: coordinatesProp,
		showDests: showDestsProp,
		choosePromotion,
		drawMode = false,
		onmove
	}: Props = $props();

	const premoves = $derived(premovesProp ?? settings.current.premoves);
	const coordinates = $derived(coordinatesProp ?? settings.current.coordinates);
	const showDests = $derived(showDestsProp ?? settings.current.showLegalMoves);
	const animationMs = $derived(
		animationProp ?? (reducedMotion.current ? 0 : ANIMATION_MS[settings.current.animation])
	);

	let el: HTMLDivElement;
	let frame: HTMLDivElement;
	let api: Api | undefined;
	let promotion = $state<{
		to: SquareName;
		color: Color;
		done: (role: Role | null) => void;
	} | null>(null);
	let drawFrom = $state<SquareName | null>(null);
	/** The user's own arrows and highlights, as chessground holds them. */
	let drawn = $state.raw<readonly DrawShape[]>([]);
	/** The arrow being right-dragged, until the button comes up. */
	let drawing = $state.raw<DrawShape | null>(null);

	const planned = $derived([...shapes, ...drawn].filter((s) => !s.customSvg));
	const arrows = $derived([...planned, ...(drawing ? [drawing] : [])].filter((s) => s.dest));

	const PROMOTION_CHAR: Partial<Record<Role, string>> = {
		queen: 'q',
		rook: 'r',
		bishop: 'b',
		knight: 'n'
	};

	function config(): Config {
		const turn = turnOf(fen);
		const canMove = movable === 'both' || movable === turn;
		const custom = new Map<Key, string>();
		for (const s of planned) if (!s.dest) custom.set(s.orig, `highlight brush-${s.brush}`);
		if (drawFrom) custom.set(drawFrom as Key, `${custom.get(drawFrom as Key) ?? ''} draw-origin`);
		return {
			fen,
			orientation,
			turnColor: turn,
			lastMove: lastMove ? [...lastMove] : undefined,
			check: isCheck(fen),
			coordinates,
			ranksPosition: 'left',
			animation: { enabled: animationMs > 0, duration: animationMs },
			movable: {
				free: false,
				color: movable ?? undefined,
				dests: canMove ? destsOf(fen) : new Map(),
				// Dests stay on so a dragged piece outlines its target; CSS hides the dots.
				showDests: true,
				rookCastle: false
			},
			premovable: { enabled: premoves && movable !== null && movable !== 'both' },
			highlight: {
				lastMove: settings.current.highlightLastMove,
				check: true,
				custom
			},
			// Chessground draws only the custom SVG; arrows and highlights are the board's own.
			drawable: { autoShapes: shapes.filter((s) => s.customSvg) }
		};
	}

	function pickPromotion(to: SquareName, color: Color): Promise<Role | null> {
		if (settings.current.autoQueen) return Promise.resolve('queen');
		if (choosePromotion) return choosePromotion(to, color);
		return new Promise((done) => (promotion = { to, color, done }));
	}

	async function afterMove(orig: Key, dest: Key) {
		const piece = api?.state.pieces.get(dest);
		const promotes = piece?.role === 'pawn' && (dest[1] === '1' || dest[1] === '8');
		if (!promotes) return onmove?.(`${orig}${dest}` as Uci);
		const role = await pickPromotion(dest as SquareName, piece.color);
		if (!role) return api?.set(config());
		onmove?.(`${orig}${dest}${PROMOTION_CHAR[role]}` as Uci);
	}

	function squareAt(event: MouseEvent): SquareName {
		const rect = el.getBoundingClientRect();
		const x = Math.min(7, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * 8)));
		const y = Math.min(7, Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * 8)));
		const file = orientation === 'white' ? x : 7 - x;
		const rank = orientation === 'white' ? 7 - y : y;
		return `${'abcdefgh'[file]}${rank + 1}` as SquareName;
	}

	function drawTap(event: MouseEvent) {
		if (!api) return;
		const square = squareAt(event);
		if (!drawFrom) {
			drawFrom = square;
			return;
		}
		const shape: DrawShape = {
			orig: drawFrom as Key,
			dest: square === drawFrom ? undefined : (square as Key),
			brush: 'green'
		};
		drawFrom = null;
		const same = drawn.findIndex((s) => s.orig === shape.orig && s.dest === shape.dest);
		drawn = same >= 0 ? drawn.filter((_, i) => i !== same) : [...drawn, shape];
		api.setShapes([...drawn]);
	}

	/** Follows chessground's in-progress drawing each frame while a right-drag lasts. */
	function followDrawing() {
		const step = () => {
			const current = api?.state.drawable.current;
			const next = current?.dest
				? { orig: current.orig, dest: current.dest, brush: current.brush }
				: null;
			if (
				next?.orig !== drawing?.orig ||
				next?.dest !== drawing?.dest ||
				next?.brush !== drawing?.brush
			)
				drawing = next;
			if (current) requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	}

	$effect(() => {
		const board = untrack(() => {
			const initial = config();
			return Chessground(el, {
				...initial,
				disableContextMenu: true,
				addDimensionsCssVarsTo: frame,
				// Marks the square under a dragged piece with .hover, for touch as well as mouse.
				jsHover: true,
				movable: { ...initial.movable, events: { after: afterMove } },
				drawable: { ...initial.drawable, onChange: (shapes) => (drawn = [...shapes]) }
			});
		});
		api = board;
		return () => {
			board.destroy();
			api = undefined;
		};
	});

	let shown = untrack(() => ({ fen, coordinates, orientation }));

	$effect(() => {
		const next = config();
		if (!api) return;
		// Setting a fen wipes the user's arrows, so it is sent only when the position changes.
		const { fen: nextFen, ...rest } = next;
		const moved = nextFen !== shown.fen;
		api.set(moved ? next : rest);
		// A new position clears the user's drawings inside chessground.
		if (moved && drawn.length) drawn = [];
		shown.fen = fen;
		if (coordinates !== shown.coordinates || orientation !== shown.orientation) {
			shown = { fen, coordinates, orientation };
			api.redrawAll();
		}
		if (!next.premovable?.enabled) api.cancelPremove();
		else if (next.movable?.color === next.turnColor) api.playPremove();
	});

	// A right click cancels a premove, as a tap on an empty square does, and may start a drawing.
	function onRightClick(event: MouseEvent) {
		if (event.button !== 2) return;
		if (api?.state.premovable.current) api.cancelPremove();
		followDrawing();
	}

	$effect(() => {
		if (!drawMode) drawFrom = null;
	});
</script>

<div
	bind:this={frame}
	class="board-frame"
	class:hide-dests={!showDests}
	class:classed={lastMoveClass !== null}
	style={boardStyle(settings.current.board, settings.current.pieces)}
	style:--move-class={lastMoveClass && MOVE_CLASSES[lastMoveClass].color}
>
	<div class="board" bind:this={el} onmousedowncapture={onRightClick}></div>
	<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">
		{#each arrows as arrow}
			<path
				class="brush-{arrow.brush}"
				d={arrowPath(arrow.orig as SquareName, arrow.dest as SquareName, orientation)}
			/>
		{/each}
	</svg>
	{#if drawMode}
		<button class="draw-layer" aria-label="Draw on the board" onclick={drawTap}></button>
	{/if}
	{#if promotion}
		<Promotion
			to={promotion.to}
			color={promotion.color}
			{orientation}
			pieces={settings.current.pieces}
			onpick={(role) => {
				promotion?.done(role);
				promotion = null;
			}}
		/>
	{/if}
</div>

<style>
	.board-frame {
		position: relative;
		width: 100%;
		aspect-ratio: 1;
		container-type: inline-size;
		user-select: none;
		-webkit-user-select: none;
	}

	.board {
		width: 100%;
		height: 100%;
		touch-action: none;
	}

	.draw-layer {
		position: absolute;
		inset: 0;
		z-index: 20;
		background: none;
		border: 0;
		padding: 0;
		cursor: crosshair;
	}
</style>
