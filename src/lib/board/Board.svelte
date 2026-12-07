<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { Chessground } from '@lichess-org/chessground';
	import type { Api } from '@lichess-org/chessground/api';
	import type { Config } from '@lichess-org/chessground/config';
	import type { DrawShape } from '@lichess-org/chessground/draw';
	import { read as readPieces } from '@lichess-org/chessground/fen';
	import type { Key } from '@lichess-org/chessground/types';
	import '@lichess-org/chessground/assets/chessground.base.css';
	import './board.css';
	import { destsOf, isCheck, turnOf } from '#lib/chess/position.ts';
	import type { Color, Fen, GameResult, Role, SquareName, Uci } from '#lib/chess/types.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';
	import Promotion from './Promotion.svelte';
	import Flourishes from './flourishes/Flourishes.svelte';
	import ResultMarks from './flourishes/ResultMarks.svelte';
	import { arrowPath } from './arrows.ts';
	import { ANIMATION_MS } from './motion.ts';
	import { slideOnCompositor } from './slides.ts';
	import { draws, relayPress } from './drawing.ts';
	import { premoveDests, premovePress, virtualPlacement, type Premoves } from './premoves.ts';
	import {
		placementOf,
		replaySchedule,
		routeBetween,
		stagedPiece,
		type ReplayStep,
		type Route
	} from './replay.ts';
	import { boardStyle } from './themes.ts';

	interface Props {
		fen: Fen;
		/**
		 * The positions from the start to `fen`, which ends it. A jump of two or three moves
		 * between two such lines replays the moves in between; a longer one animates straight there.
		 */
		line?: readonly Fen[];
		orientation: Color;
		/** The colour the user moves by hand. Null blocks moves. */
		movable: Color | 'both' | null;
		lastMove?: readonly [SquareName, SquareName] | null;
		/**
		 * Tints the last move's squares in this class's colour instead of the plain highlight.
		 * A class with a flourish, as brilliant has, plays it when the move first shows.
		 */
		lastMoveClass?: MoveClass | null;
		/**
		 * How the game ended, marked on the kings' squares while the board shows `fen`, the
		 * position it ended in.
		 */
		ending?: { readonly result: GameResult; readonly fen: Fen } | null;
		/** Moves queued for the next turns of the colour in `movable`, shown played out. */
		premoves?: Premoves;
		/** Takes a move made during the other colour's turn. Without it, that turn blocks moves. */
		onpremove?: (uci: Uci) => void;
		/**
		 * Called when a right-click, or a press with the draw key, drops the queued premoves. It
		 * then does nothing else. No other press on the board drops them.
		 */
		oncancelpremoves?: () => void;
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
		 * over the board. Skipped for a queen when `autoQueen` is on.
		 */
		choosePromotion?: (to: SquareName, color: Color) => Promise<Role | null>;
		/** Defaults to the auto-queen setting. */
		autoQueen?: boolean;
		/** Taps draw instead of moving: one square then another for an arrow, the same square twice for a circle. */
		drawMode?: boolean;
		onmove?: (uci: Uci) => void;
	}

	const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)');
	const touch = new MediaQuery('(pointer: coarse)');
	/**
	 * How far a press moves before it drags the piece, in CSS pixels. A finger wobbles as it taps,
	 * and a tap that started a drag would lift the piece and could drop it on the next square.
	 */
	const DRAG_PX = { mouse: 3, touch: 10 } as const;

	let {
		fen,
		line,
		orientation,
		movable,
		lastMove = null,
		lastMoveClass = null,
		ending = null,
		premoves = [],
		onpremove,
		oncancelpremoves,
		shapes = [],
		animationMs: animationProp,
		coordinates: coordinatesProp,
		showDests: showDestsProp,
		choosePromotion,
		autoQueen: autoQueenProp,
		drawMode = false,
		onmove
	}: Props = $props();

	const turn = $derived(turnOf(fen));
	const side = $derived(movable === 'white' || movable === 'black' ? movable : null);
	/** Whether a move made now is a premove: the other colour is to move. */
	const premoving = $derived(!!onpremove && side !== null && side !== turn);
	const queue = $derived(side ? premoves : []);
	/** The pieces as shown: the real position, or the one the queued premoves leave. */
	const placement = $derived(
		side && queue.length ? virtualPlacement(fen, side, queue) : fen.split(' ')[0]!
	);
	const path = $derived(line?.at(-1) === fen ? line : [fen]);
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
	let drawn = $state.raw<readonly DrawShape[]>([]);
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
		const canMove = movable === 'both' || movable === turn;
		const custom = new Map<Key, string>();
		const tint = (square: string, name: string) =>
			custom.set(square as Key, `${custom.get(square as Key) ?? ''} ${name}`.trim());
		for (const s of planned) if (!s.dest) tint(s.orig, `highlight brush-${s.brush}`);
		for (const { uci } of queue)
			for (const square of [uci.slice(0, 2), uci.slice(2, 4)]) tint(square, 'premove');
		if (drawFrom) tint(drawFrom, 'draw-origin');
		return {
			orientation,
			turnColor: premoving ? side! : turn,
			lastMove: lastMove ? [...lastMove] : undefined,
			check: isCheck(fen) ? turn : false,
			coordinates,
			ranksPosition: 'left',
			animation: { enabled: animationMs > 0, duration: animationMs },
			movable: {
				free: false,
				color: movable ?? undefined,
				dests: premoving ? premoveDests(fen, side!, queue) : canMove ? destsOf(fen) : new Map(),
				// Dests stay on so a dragged piece outlines its target; CSS hides the dots.
				showDests: true,
				rookCastle: false
			},
			premovable: { enabled: false },
			// Each press waits out the distance on touch; chessground would otherwise drop it for
			// every press after the first drag.
			draggable: {
				distance: touch.current ? DRAG_PX.touch : DRAG_PX.mouse,
				autoDistance: !touch.current
			},
			highlight: {
				lastMove: settings.current.highlightLastMove,
				check: true,
				custom
			},
			drawable: { autoShapes: shapes.filter((s) => s.customSvg) }
		};
	}

	function pickPromotion(to: SquareName, color: Color): Promise<Role | null> {
		if (autoQueenProp ?? settings.current.autoQueen) return Promise.resolve('queen');
		if (choosePromotion) return choosePromotion(to, color);
		return new Promise((done) => (promotion = { to, color, done }));
	}

	/** Set while a promotion waits for its piece, so the board keeps the pawn where it was dropped. */
	let promoting = $state(false);

	async function afterMove(orig: Key, dest: Key) {
		const piece = readPieces(shown.placement).get(orig);
		const promotes = piece?.role === 'pawn' && (dest[1] === '1' || dest[1] === '8');
		if (premoving) onpremove?.(`${orig}${dest}` as Uci);
		else if (!promotes) onmove?.(`${orig}${dest}` as Uci);
		else {
			promoting = true;
			const role = await pickPromotion(dest as SquareName, piece.color);
			promoting = false;
			if (role) onmove?.(`${orig}${dest}${PROMOTION_CHAR[role]}` as Uci);
		}
		await tick();
		if (api && !promoting && placement !== api.getFen()) api.set({ fen: placement });
	}

	function squareAt(event: { clientX: number; clientY: number }): SquareName {
		const rect = el.getBoundingClientRect();
		const x = Math.min(7, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * 8)));
		const y = Math.min(7, Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * 8)));
		const file = orientation === 'white' ? x : 7 - x;
		const rank = orientation === 'white' ? 7 - y : y;
		return `${'abcdefgh'[file]}${rank + 1}` as SquareName;
	}

	function drawTap(event: MouseEvent) {
		if (!api) return;
		settle();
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
				fen: placement,
				disableContextMenu: true,
				// Lets the copy of a mouse press that `onPress` sends start a drag.
				trustAllEvents: true,
				addDimensionsCssVarsTo: frame,
				// Marks the square under a dragged piece with .hover, for touch as well as mouse.
				jsHover: true,
				movable: { ...initial.movable, events: { after: afterMove } },
				drawable: { ...initial.drawable, onChange: (shapes) => (drawn = [...shapes]) },
				// A rebuilt board, as a flip makes, needs its slides taken over again.
				events: { insert: () => api && slideOnCompositor(api.state) }
			});
		});
		slideOnCompositor(board.state);
		api = board;
		return () => {
			stopReplay();
			board.destroy();
			api = undefined;
		};
	});

	let shown = untrack(() => ({ fen, placement, coordinates, orientation, virtual: false }));

	/**
	 * Puts the opponent's piece that just moved back on its square, so its move animates from
	 * there even when a premove had taken it off the board.
	 */
	function stageMover(from: SquareName) {
		const piece = readPieces(shown.fen).get(from as Key);
		if (api && piece && piece.color !== side) api.state.pieces.set(from as Key, piece);
	}

	/** The line to the position chessground shows, behind `path` while a replay is on its way. */
	let onScreen = untrack(() => path);
	let replay: {
		readonly route: Route;
		readonly steps: readonly ReplayStep[];
		/** How many steps have started. */
		started: number;
		timer?: ReturnType<typeof setTimeout>;
	} | null = null;
	/** Set while a replay runs, which hides the marks of the positions it passes through. */
	let replaying = $state(false);

	/**
	 * Replays the moves of `route` step by step. Only the pieces move: the last move, check and
	 * the shapes of the target come at the end, so those of the positions between never show.
	 */
	function startReplay(route: Route, steps: readonly ReplayStep[]) {
		stopReplay();
		replaying = true;
		replay = { route, steps, started: 0 };
		api?.selectSquare(null);
		api?.set({
			lastMove: undefined,
			check: false,
			highlight: { custom: new Map() },
			drawable: { autoShapes: [] }
		});
		advance();
	}

	function advance() {
		if (!api || !replay) return;
		const { route, steps } = replay;
		const step = steps[replay.started]!;
		const from = replay.started ? steps[replay.started - 1]!.to : 0;
		const staged =
			step.to - from === 1 ? stagedPiece(route.positions[from]!, route.positions[step.to]!) : null;
		if (staged) api.state.pieces.set(staged.square as Key, staged.piece);
		api.set({
			fen: placementOf(route.positions[step.to]!),
			animation: { enabled: true, duration: step.ms }
		});
		onScreen = route.lineAt(step.to);
		replay.started++;
		replay.timer = setTimeout(replay.started < steps.length ? advance : finish, step.ms);
	}

	/** Shows the target in full once its pieces are in place. */
	function finish() {
		stopReplay();
		if (!api) return;
		const next = config();
		api.set(api.getFen() === placement ? next : { ...next, fen: placement });
		onScreen = path;
	}

	function stopReplay() {
		if (!replay) return;
		clearTimeout(replay.timer);
		replay = null;
		replaying = false;
	}

	/** Puts a replay straight on its target, so whatever comes next acts on the board as it will be. */
	function settle() {
		if (!replay || !api) return;
		stopReplay();
		api.state.animation.current = undefined;
		api.set({ ...config(), fen: placement, animation: { enabled: false } });
		api.set({ animation: { enabled: animationMs > 0, duration: animationMs } });
		onScreen = path;
	}

	/** Brings chessground in line with the props, the pieces included. */
	function sync() {
		// An effect tracks only what it reads, so every input is read before the early return.
		const next = config();
		const target = placement;
		const to = path;
		const moved = fen !== shown.fen;
		if (!api || promoting) return;
		// Compared with the last props, not chessground's board: chessground reports a move on a
		// timer, and redrawing from stale props in between would take the move back.
		const redraw = target !== shown.placement;
		const turned = coordinates !== shown.coordinates || orientation !== shown.orientation;
		if ((moved || redraw) && drawn.length) {
			drawn = [];
			api.setShapes([]);
		}
		// A jump replays from wherever the board stands, even midway through another replay.
		const route =
			redraw && !turned && !queue.length && !shown.virtual ? routeBetween(onScreen, to) : null;
		const steps = route ? replaySchedule(route.positions.length - 1, animationMs) : [];
		if (route && steps.length) startReplay(route, steps);
		else if (replay && turned) settle();
		else if (!replay || redraw) {
			const midway = replay !== null;
			stopReplay();
			if (redraw && moved && shown.virtual && lastMove) stageMover(lastMove[0]);
			// Setting a fen wipes the user's arrows, so it is sent only when the pieces change.
			api.set(redraw || midway ? { ...next, fen: target } : next);
			onScreen = to;
		}
		if (turned) api.redrawAll();
		shown = { fen, placement: target, coordinates, orientation, virtual: queue.length > 0 };
		settleOn(fen);
	}

	/** The position whose pieces have come to rest on the board. A flourish waits for it. */
	let settledFen = $state<Fen | null>(null);

	/**
	 * Marks `target` settled once its pieces are in place: any replay to it has finished or been
	 * cut short, and chessground has finished animating.
	 */
	function settleOn(target: Fen) {
		const check = () => {
			if (!api || shown.fen !== target) return;
			if (replay || api.state.animation.current) requestAnimationFrame(check);
			else settledFen = target;
		};
		check();
	}

	$effect(sync);

	/** chessground caches where the board sits and only re-measures on a resize or a scroll. */
	function remeasure() {
		api?.state.dom.bounds.clear();
	}

	/**
	 * Acts on a press while the player premoves, and whether it took the press from chessground,
	 * which keeps only picking up the player's pieces, so a drag still starts there. The press
	 * never drops the queued premoves.
	 */
	function pressPremoves(event: MouseEvent | TouchEvent, at: { clientX: number; clientY: number }) {
		if (!api || !premoving || drawMode) return false;
		const selected = (api.state.selected as SquareName | undefined) ?? null;
		const press = premovePress(fen, side!, queue, selected, squareAt(at));
		if (press.kind === 'select') return false;
		event.stopPropagation();
		// Also keeps a touch from sending the press again as a mouse press.
		event.preventDefault();
		api.selectSquare(null);
		if (press.kind === 'premove') onpremove?.(press.uci);
		return true;
	}

	function onTouch(event: TouchEvent) {
		remeasure();
		settle();
		const touch = event.touches[0];
		if (event.touches.length === 1 && touch && !pressPremoves(event, touch)) followLift();
	}

	/**
	 * Whether a finger drags a piece, past the distance that tells a drag from a tap. Chessground
	 * marks the piece under a press as dragging from the start, so this is what lifts it.
	 */
	let lifted = $state(false);

	function followLift() {
		const step = () => {
			const current = api?.state.draggable.current;
			lifted = !!current?.started;
			if (current) requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	}

	$effect(() => {
		// Svelte binds a touchstart attribute as passive, which could not cancel the press.
		el.addEventListener('touchstart', onTouch, { capture: true, passive: false });
		return () => el.removeEventListener('touchstart', onTouch, { capture: true });
	});

	function onPress(event: MouseEvent) {
		remeasure();
		settle();
		if (!event.isTrusted) return;
		const key = settings.current.drawKey;
		const drawPress = draws(event, key);
		if (drawPress && queue.length && oncancelpremoves) {
			event.stopPropagation();
			event.preventDefault();
			return oncancelpremoves();
		}
		if (!drawPress && event.button === 0 && pressPremoves(event, event)) return;
		const relay = relayPress(event, key);
		if (relay) {
			event.stopPropagation();
			event.preventDefault();
			const { clientX, clientY, screenX, screenY } = event;
			const init = {
				...relay,
				buttons: relay.button === 2 ? 2 : 1,
				clientX,
				clientY,
				screenX,
				screenY
			};
			event.target?.dispatchEvent(
				new MouseEvent('mousedown', { ...init, bubbles: true, cancelable: true })
			);
		}
		if (drawPress) followDrawing();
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
	class:replaying
	class:lifted
	style={boardStyle(settings.current.board, settings.current.pieces)}
	style:--move-class={lastMoveClass && MOVE_CLASSES[lastMoveClass].color}
>
	<div class="board" bind:this={el} onmousedowncapture={onPress}></div>
	<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">
		{#each arrows as arrow}
			<path
				class="brush-{arrow.brush}"
				d={arrowPath(arrow.orig as SquareName, arrow.dest as SquareName, orientation)}
			/>
		{/each}
	</svg>
	<Flourishes
		{fen}
		{lastMove}
		moveClass={lastMoveClass}
		{orientation}
		settled={settledFen === fen}
	/>
	{#if ending}
		<ResultMarks
			result={ending.result}
			fen={ending.fen}
			{orientation}
			showing={ending.fen === fen && settledFen === fen}
		/>
	{/if}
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
	}

	.board {
		width: 100%;
		height: 100%;
		touch-action: none;
	}

	.replaying .arrows,
	.replaying :global(.flourish) {
		display: none;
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
