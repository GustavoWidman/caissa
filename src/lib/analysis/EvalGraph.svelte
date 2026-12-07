<script lang="ts" module>
	import type { MoveClass } from '#lib/review/index.ts';

	export interface GraphMark {
		/** The position after the move. */
		readonly index: number;
		readonly class: MoveClass;
	}

	/** The classes that get a dot on the graph. */
	export const GRAPH_CLASSES: ReadonlySet<MoveClass> = new Set([
		'brilliant',
		'great',
		'mistake',
		'miss',
		'blunder'
	]);

	/**
	 * A smooth path through `points` that never overshoots them, so the curve stays between
	 * the two sides' edges: monotone cubic segments (Fritsch and Carlson), from the first point.
	 */
	export function smoothPath(points: readonly (readonly [number, number])[]): string {
		const n = points.length;
		if (n === 0) return '';
		const at = ([x, y]: readonly [number, number]) => `${x.toFixed(1)},${y.toFixed(1)}`;
		if (n === 1) return '';
		const slope = (i: number) =>
			(points[i + 1]![1] - points[i]![1]) / (points[i + 1]![0] - points[i]![0] || 1);
		const secants = Array.from({ length: n - 1 }, (_, i) => slope(i));
		const tangents = points.map((_, i) => {
			if (i === 0) return secants[0]!;
			if (i === n - 1) return secants[n - 2]!;
			const [a, b] = [secants[i - 1]!, secants[i]!];
			return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
		});
		let d = '';
		for (let i = 0; i < n - 1; i++) {
			const [x0, y0] = points[i]!;
			const [x1, y1] = points[i + 1]!;
			const third = (x1 - x0) / 3;
			d += ` C${at([x0 + third, y0 + tangents[i]! * third])} ${at([x1 - third, y1 - tangents[i + 1]! * third])} ${at([x1, y1])}`;
		}
		return d;
	}
</script>

<script lang="ts">
	import Notation from '#lib/ui/Notation.svelte';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';

	interface Props {
		/** White's expected points in each position known so far, from 0 to 1. */
		points: readonly number[];
		/** Positions in the game, so the scale holds while `points` fills in. */
		total: number;
		marks: readonly GraphMark[];
		/** The position on the board. */
		current: number;
		/** The tooltip text for a position. */
		describe: (index: number) => string;
		onjump: (index: number) => void;
		/**
		 * Whether a finger or a press drawn along the graph goes to each position it passes; else
		 * it shows where it is, and goes there once let go.
		 */
		live?: boolean;
	}

	let { points, total, marks, current, describe, onjump, live = true }: Props = $props();

	let width = $state(0);
	let height = $state(0);
	/** The position under the pointer, and whether it presses on the graph. */
	let hover = $state<number | null>(null);
	let pressed = $state(false);

	const PAD = 6;
	const step = $derived(total > 1 ? width / (total - 1) : width);
	const x = (index: number) => index * step;
	const y = (white: number) => PAD + (1 - white) * (height - 2 * PAD);

	const curve = $derived(smoothPath(points.map((p, i) => [x(i), y(p)] as const)));
	const area = $derived(
		points.length > 1
			? `M0,${height} L0,${y(points[0]!).toFixed(1)}${curve} L${x(points.length - 1).toFixed(1)},${height} Z`
			: ''
	);

	/** Where the positions not analysed yet start. */
	const known = $derived(points.length ? x(points.length - 1) : 0);

	const indexAt = (clientX: number, box: DOMRect) =>
		Math.max(0, Math.min(points.length - 1, Math.round((clientX - box.left) / (step || 1))));

	const at = (event: PointerEvent) =>
		indexAt(event.clientX, (event.currentTarget as Element).getBoundingClientRect());

	function press(event: PointerEvent) {
		if (!points.length || event.button > 0) return;
		(event.currentTarget as Element).setPointerCapture?.(event.pointerId);
		pressed = true;
		hover = at(event);
		if (live) onjump(hover);
	}

	function move(event: PointerEvent) {
		if (!points.length) return;
		if (!pressed && event.pointerType !== 'mouse') return;
		const index = at(event);
		if (pressed && live && index !== hover) onjump(index);
		hover = index;
	}

	function release(event: PointerEvent) {
		if (!pressed) return;
		pressed = false;
		if (!live && hover !== null) onjump(hover);
		if (event.pointerType !== 'mouse') hover = null;
	}

	function cancel() {
		pressed = false;
		hover = null;
	}

	function key(event: KeyboardEvent) {
		const delta = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[event.key];
		if (delta === undefined) return;
		event.preventDefault();
		event.stopPropagation();
		onjump(Math.max(0, Math.min(points.length - 1, current + delta)));
	}

	const TIP = 160;
	const tipLeft = $derived(
		hover === null ? 0 : Math.max(0, Math.min(width - TIP, x(hover) - TIP / 2))
	);
	/** The tip stands at the foot while the pointer is in the graph's upper half. */
	const tipLow = $derived(hover !== null && hover < points.length && points[hover]! > 0.5);
	const nowAt = $derived(Math.min(current, points.length - 1));
</script>

<div
	class="graph"
	class:pressed
	role="slider"
	tabindex="0"
	aria-label="Evaluation graph"
	aria-valuemin={0}
	aria-valuemax={Math.max(0, total - 1)}
	aria-valuenow={current}
	aria-valuetext={points.length ? describe(current) : undefined}
	bind:clientWidth={width}
	bind:clientHeight={height}
	onpointerdown={press}
	onpointermove={move}
	onpointerup={release}
	onpointercancel={cancel}
	onpointerleave={() => !pressed && (hover = null)}
	onkeydown={key}
>
	{#if width > 0 && height > 0}
		<svg {width} {height} aria-hidden="true">
			<!-- The curve fades in where it first draws, rather than filling the box in one frame. -->
			{#if area}<path class="white" d={area} />{/if}
			{#if points.length < total}
				<rect class="pending" x={known} width={Math.max(0, width - known)} {height} />
			{/if}
			<line class="mid" x1="0" x2={width} y1={height / 2} y2={height / 2} />
			{#each marks as mark (mark.index)}
				{#if mark.index < points.length}
					<line
						class="moment"
						x1={x(mark.index)}
						x2={x(mark.index)}
						y1="0"
						y2={height}
						stroke={MOVE_CLASSES[mark.class].color}
					/>
				{/if}
			{/each}
			<line class="now" x1={x(current)} x2={x(current)} y1="0" y2={height} />
			{#each marks as mark (mark.index)}
				{#if mark.index < points.length}
					<circle
						class="dot"
						cx={x(mark.index)}
						cy={y(points[mark.index]!)}
						r="4.5"
						fill={MOVE_CLASSES[mark.class].color}
					/>
				{/if}
			{/each}
			{#if hover !== null}
				<line class="cross" x1={x(hover)} x2={x(hover)} y1="0" y2={height} />
				{#if hover < points.length}
					<circle class="spot" cx={x(hover)} cy={y(points[hover]!)} r="4" />
				{/if}
			{:else if nowAt >= 0 && current > 0}
				<circle class="here" cx={x(nowAt)} cy={y(points[nowAt]!)} r="3.5" />
			{/if}
		</svg>
	{/if}
	{#if hover !== null}
		<div class="tip" class:low={tipLow} style:left="{tipLeft}px" style:width="{TIP}px">
			<Notation text={describe(hover)} />
		</div>
	{/if}
</div>

<style>
	/* `--graph-height` fits the graph to a row of a given height, such as a phone's strip. */
	.graph {
		position: relative;
		height: var(--graph-height, 5.5rem);
		border-radius: var(--radius-md);
		background: var(--black-side);
		box-shadow: var(--hairline);
		overflow: hidden;
		cursor: pointer;
		touch-action: pan-y;
		outline-offset: 2px;
	}

	.graph:focus-visible {
		outline: 2px solid var(--focus);
	}

	svg {
		display: block;
	}

	.white {
		fill: var(--white-side);
		transition: d var(--dur-data) var(--ease-out);
		animation: arrive var(--dur-slow) var(--ease-out);
	}

	@keyframes arrive {
		from {
			opacity: 0;
		}
	}

	/* Neither side's colour, so positions not analysed yet read as unknown rather than lost. */
	.pending {
		fill: color-mix(in srgb, var(--text-faint) 35%, var(--surface-2));
	}

	.mid {
		stroke: color-mix(in srgb, var(--white-side) 30%, var(--black-side));
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}

	/* A key moment: a faint rule in its class's colour, under its dot on the curve. */
	.moment {
		stroke-width: 1.5;
		opacity: 0.35;
	}

	.now {
		stroke: var(--primary);
		stroke-width: 2;
	}

	/* Where the pointer is: a line across both sides' colours, and the position on the curve. */
	.cross {
		stroke: var(--focus);
		stroke-width: 1.5;
	}

	.spot,
	.here {
		fill: var(--primary);
		stroke: var(--white-side);
		stroke-width: 2;
		pointer-events: none;
	}

	.spot {
		fill: var(--focus);
	}

	.dot {
		stroke: var(--black-side);
		stroke-width: 1.5;
	}

	.tip {
		position: absolute;
		top: 4px;
		padding: 2px 6px;
		border-radius: var(--radius-sm);
		background: var(--speech);
		box-shadow: var(--shadow-2);
		color: var(--on-speech);
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
		text-align: center;
		pointer-events: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.tip.low {
		top: auto;
		bottom: 4px;
	}
</style>
