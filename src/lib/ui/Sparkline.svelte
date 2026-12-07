<script lang="ts">
	interface Props {
		/** The values, oldest first. Fewer than two draw a flat line. */
		values: readonly number[];
		/** Read by screen readers. Without it the line is decorative. */
		label?: string;
	}

	let { values, label }: Props = $props();

	/** The drawing's size; the line stretches to the box it is given. */
	const W = 100;
	const H = 32;
	/** Room above and below the line for its stroke and the dot at its end. */
	const PAD = 4;

	const points = $derived.by(() => {
		const ys = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
		const lo = Math.min(...ys);
		const hi = Math.max(...ys);
		const span = hi - lo || 1;
		return ys.map((v, i) => ({
			x: (i / (ys.length - 1)) * W,
			// A flat line sits in the middle rather than on the floor.
			y: hi === lo ? H / 2 : PAD + (1 - (v - lo) / span) * (H - 2 * PAD)
		}));
	});

	const line = $derived(points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '));
	const area = $derived(`0,${H} ${line} ${W},${H}`);
	const end = $derived(points.at(-1)!);
	const falling = $derived(values.length > 1 && values.at(-1)! < values.at(-2)!);
</script>

<span class="sparkline" class:falling role={label ? 'img' : undefined} aria-label={label}>
	<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
		<polygon class="area" points={area} />
		<polyline class="line" points={line} />
	</svg>
	<span class="dot" style:left="{end.x}%" style:top="{(end.y / H) * 100}%" aria-hidden="true"
	></span>
</span>

<style>
	/* A rating's course: a line over a soft fill, with a dot on where it stands now. */
	.sparkline {
		--spark: var(--primary);
		position: relative;
		display: block;
		width: 100%;
		height: 100%;
	}

	.falling {
		--spark: var(--danger);
	}

	svg {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
	}

	.area {
		fill: color-mix(in srgb, var(--primary) 16%, transparent);
	}

	.line {
		fill: none;
		stroke: var(--primary);
		stroke-width: 2.5px;
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}

	.dot {
		position: absolute;
		width: 8px;
		height: 8px;
		translate: -50% -50%;
		border: 2px solid var(--surface);
		border-radius: 50%;
		background: var(--spark);
		box-sizing: content-box;
	}
</style>
