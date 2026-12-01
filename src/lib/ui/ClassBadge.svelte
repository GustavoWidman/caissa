<script lang="ts">
	import type { MoveClass } from '#lib/review/index.ts';
	import { MOVE_CLASSES, badgeSvg } from './classes.ts';

	interface Props {
		moveClass: MoveClass;
		size?: number;
	}

	let { moveClass, size = 18 }: Props = $props();
</script>

<svg
	class="badge"
	width={size}
	height={size}
	viewBox="-11 -10.6 22 22"
	role="img"
	aria-label={MOVE_CLASSES[moveClass].label}
>
	{@html badgeSvg(moveClass)}
</svg>

<style>
	.badge {
		flex: none;
		display: block;
	}
</style>
