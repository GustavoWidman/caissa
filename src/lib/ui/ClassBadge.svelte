<script lang="ts">
	import type { MoveClass } from '#lib/review/index.ts';
	import { MOVE_CLASSES, MOVE_MARKS, badgeSvg, markSvg, type MoveMark } from './classes.ts';

	/** A move class's badge, or a puzzle's mark of a move. */
	type Props = { size?: number } & (
		{ moveClass: MoveClass; mark?: undefined } | { mark: MoveMark; moveClass?: undefined }
	);

	let { moveClass, mark, size = 18 }: Props = $props();

	const label = $derived(mark ? MOVE_MARKS[mark].label : MOVE_CLASSES[moveClass!].label);
	const svg = $derived(mark ? markSvg(mark) : badgeSvg(moveClass!));
</script>

<svg
	class="badge"
	width={size}
	height={size}
	viewBox="-11 -10.6 22 22"
	role="img"
	aria-label={label}
>
	{@html svg}
</svg>

<style>
	.badge {
		flex: none;
		display: block;
	}
</style>
