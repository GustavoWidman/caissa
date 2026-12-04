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
</script>

<script lang="ts">
	import { untrack } from 'svelte';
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
	}

	let { points, total, marks, current, describe, onjump }: Props = $props();

	/** Whether the graph first showed with nothing known, so its curve fades in as it arrives. */
	const arrives = untrack(() => points.length === 0);

	let width = $state(0);
	let height = $state(0);
	let hover = $state<number | null>(null);

	const PAD = 6;
	const step = $derived(total > 1 ? width / (total - 1) : width);
	const x = (index: number) => index * step;
	const y = (white: number) => PAD + (1 - white) * (height - 2 * PAD);

	const curve = $derived(points.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(' '));
	const area = $derived(
		points.length
			? `M0,${height} L${curve.replaceAll(' ', ' L')} L${x(points.length - 1).toFixed(1)},${height} Z`
			: ''
	);

	/** Where the positions not analysed yet start. */
	const known = $derived(points.length ? x(points.length - 1) : 0);

	const indexAt = (clientX: number, box: DOMRect) =>
		Math.max(0, Math.min(points.length - 1, Math.round((clientX - box.left) / (step || 1))));

	function pointer(event: PointerEvent) {
		if (!points.length) return;
		hover = indexAt(event.clientX, (event.currentTarget as Element).getBoundingClientRect());
	}

	function jump(event: PointerEvent) {
		if (!points.length) return;
		onjump(indexAt(event.clientX, (event.currentTarget as Element).getBoundingClientRect()));
	}

	function key(event: KeyboardEvent) {
		const delta = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[event.key];
		if (delta === undefined) return;
		event.preventDefault();
		event.stopPropagation();
		onjump(Math.max(0, Math.min(points.length - 1, current + delta)));
	}

	const tipIndex = $derived(hover ?? null);
	const tipLeft = $derived(
		tipIndex === null ? 0 : Math.max(0, Math.min(width - 160, x(tipIndex) - 80))
	);
</script>

<div
	class="graph"
	role="slider"
	tabindex="0"
	aria-label="Evaluation graph"
	aria-valuemin={0}
	aria-valuemax={Math.max(0, total - 1)}
	aria-valuenow={current}
	aria-valuetext={points.length ? describe(current) : undefined}
	bind:clientWidth={width}
	bind:clientHeight={height}
	onpointermove={pointer}
	onpointerleave={() => (hover = null)}
	onpointerdown={jump}
	onkeydown={key}
>
	{#if width > 0 && height > 0}
		<svg {width} {height} aria-hidden="true">
			{#if points.length}<path class="white" class:arrives d={area} />{/if}
			{#if points.length < total}
				<rect class="pending" x={known} width={Math.max(0, width - known)} {height} />
			{/if}
			<line class="mid" x1="0" x2={width} y1={height / 2} y2={height / 2} />
			<line class="now" x1={x(current)} x2={x(current)} y1="0" y2={height} />
			{#if hover !== null}
				<line class="cross" x1={x(hover)} x2={x(hover)} y1="0" y2={height} />
				{#if hover < points.length}
					<circle class="spot" cx={x(hover)} cy={y(points[hover]!)} r="3.5" />
				{/if}
			{/if}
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
		</svg>
	{/if}
	{#if tipIndex !== null}
		<div class="tip" style:left="{tipLeft}px">{describe(tipIndex)}</div>
	{/if}
</div>

<style>
	/* `--graph-height` fits the graph to a row of a given height, such as a phone's strip. */
	.graph {
		position: relative;
		height: var(--graph-height, 5.5rem);
		border-radius: var(--radius-sm);
		background: var(--black-side);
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
	}

	.arrives {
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
		stroke: var(--text-faint);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}

	.now {
		stroke: var(--primary);
		stroke-width: 2;
	}

	/* Where the pointer is: a line across both sides' colours, and the position on the curve. */
	.cross {
		stroke: var(--text-muted);
		stroke-width: 1.5;
	}

	.spot {
		fill: var(--primary);
		stroke: var(--black-side);
		stroke-width: 1.5;
		pointer-events: none;
	}

	.dot {
		stroke: var(--black-side);
		stroke-width: 2;
	}

	.tip {
		position: absolute;
		top: 4px;
		width: 160px;
		padding: 2px 6px;
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		border: 1px solid var(--border-strong);
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
		text-align: center;
		pointer-events: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
