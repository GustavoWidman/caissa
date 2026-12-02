<script lang="ts" module>
	/** The flash over the board, which starts with the badge's pop. */
	const FLASH_MS = 220;
	/** The badge grows in the middle of the board, */
	const POP_MS = 200;
	/** rests there at full size, */
	const HOLD_MS = 60;
	/** flies to the moved piece's square, shrinking to the size of the board's own badge, */
	const FLY_MS = 380;
	/** and bounces once where it lands, the way the board's badge pops in. */
	const LAND_MS = 120;
	/** From the flash to the badge settling on its square. */
	export const DURATION_MS = POP_MS + HOLD_MS + FLY_MS + LAND_MS;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { MOVE_CLASSES, badgeOnBoard, badgeSvg } from '#lib/ui/classes.ts';
	import type { FlourishProps } from './index.ts';

	let { square, orientation, delayMs, ondone }: FlourishProps = $props();

	/** The badge's width at its largest, in squares. */
	const BIG = 2.1;
	/** How far the flight bows off a straight line, as a share of its length. */
	const BOW = 0.4;
	/** Keyframes along the flight, enough for the curve to read as smooth. */
	const STEPS = 24;

	let flash: HTMLElement;
	let badge: HTMLElement;

	const easeInOut = (t: number) => (t < 0.5 ? 2 * t ** 2 : 1 - (-2 * t + 2) ** 2 / 2);
	const at = (ms: number) => ms / DURATION_MS;

	/** A transform for the badge, its centre `x` and `y` squares off the board's centre. */
	const place = (x: number, y: number, scale: number, turn = 0) =>
		`translate(${(x / BIG) * 100}%, ${(y / BIG) * 100}%) scale(${scale}) rotate(${turn}deg)`;

	/** Pop in the middle, rest, fly along a curve to the board's badge, land. */
	function badgeFrames(): Keyframe[] {
		const end = badgeOnBoard(square, orientation);
		const dx = end.x - 4;
		const dy = end.y - 4;
		const small = (2 * end.radius) / BIG;
		// The curve bows to the side of the straight line that faces the top of the board.
		const side = dx > 0 ? 1 : -1;
		const cx = dx / 2 + side * dy * BOW;
		const cy = dy / 2 - side * dx * BOW;
		const frames: Keyframe[] = [
			{
				offset: 0,
				transform: place(0, 0, 0.3, -24),
				opacity: 0,
				easing: 'cubic-bezier(0.3, 1.5, 0.6, 1)'
			},
			{ offset: at(POP_MS), transform: place(0, 0, 1), opacity: 1 },
			{ offset: at(POP_MS + HOLD_MS), transform: place(0, 0, 1) }
		];
		for (let i = 1; i <= STEPS; i++) {
			const t = easeInOut(i / STEPS);
			const u = 1 - t;
			frames.push({
				offset: at(POP_MS + HOLD_MS + (FLY_MS * i) / STEPS),
				transform: place(
					2 * u * t * cx + t * t * dx,
					2 * u * t * cy + t * t * dy,
					1 + (small - 1) * t
				)
			});
		}
		frames.at(-1)!.easing = 'ease-out';
		frames.push(
			{
				offset: at(DURATION_MS - LAND_MS * 0.55),
				transform: place(dx, dy, small * 1.2),
				easing: 'ease-in-out'
			},
			{ offset: 1, transform: place(dx, dy, small), opacity: 1 }
		);
		return frames;
	}

	onMount(() => {
		const animations = [
			flash.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], {
				duration: FLASH_MS,
				delay: delayMs,
				easing: 'ease-out'
			}),
			badge.animate(badgeFrames(), { duration: DURATION_MS, delay: delayMs, fill: 'forwards' })
		];
		// A cancelled flourish rejects here, and whatever cancelled it has already moved on.
		Promise.all(animations.map((a) => a.finished)).then(ondone, () => {});
		return () => animations.forEach((a) => a.cancel());
	});
</script>

<div class="flash" bind:this={flash} style:--flourish={MOVE_CLASSES.brilliant.color}></div>
<div class="badge" bind:this={badge} style:inset="{((4 - BIG / 2) / 8) * 100}%">
	<svg viewBox="-10 -10 20 20">{@html badgeSvg('brilliant')}</svg>
</div>

<style>
	.flash {
		position: absolute;
		inset: 0;
		border-radius: var(--board-radius, 4px);
		background: color-mix(in srgb, var(--flourish) 38%, transparent);
		opacity: 0;
	}

	.badge {
		position: absolute;
		opacity: 0;
		will-change: transform;
	}

	.badge svg {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
	}
</style>
