<!--
	@component
	How the game ended, on the kings' squares: the winner's crown and the way the other side lost,
	or a draw on both. The first time they show, each square lights up with its mark large in the
	middle and its name over it, and after a beat the light fades and the mark steps aside to the
	square's corner, where it stays. Later they show at rest; with reduced motion or animation off,
	they only fade in.
-->
<script lang="ts" module>
	/** The square lights up and the mark grows in, */
	const IN_MS = 300;
	/** holds there, */
	const HOLD_MS = 700;
	/** then steps aside to the corner as the light fades. */
	const ASIDE_MS = 300;
	const TOTAL_MS = IN_MS + HOLD_MS + ASIDE_MS;
	/** The mark's size while it stands in the middle of its square, against its size at rest. */
	const BIG = 1.45;
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { prefersReducedMotion } from 'svelte/motion';
	import type { Color, Fen, GameResult } from '#lib/chess/types.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import { badgeOnBoard } from '#lib/ui/classes.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { DURATIONS } from '#lib/ui/motion.ts';
	import { RESULT_MARKS, resultMarks } from './result.ts';

	interface Props {
		result: GameResult;
		/** The position the game ended in. */
		fen: Fen;
		orientation: Color;
		/** Whether the board shows `fen` with its pieces at rest. */
		showing: boolean;
	}

	let { result, fen, orientation, showing }: Props = $props();

	const marks = $derived(
		resultMarks(fen, result).map((mark) => {
			const white = orientation === 'white';
			const file = mark.square.charCodeAt(0) - 97;
			const rank = Number(mark.square[1]) - 1;
			const col = white ? file : 7 - file;
			const row = white ? 7 - rank : rank;
			// At rest the mark sits where a move's badge does, on the square's top-right corner.
			const badge = badgeOnBoard(mark.square, orientation);
			return {
				...mark,
				...RESULT_MARKS[mark.kind],
				col,
				row,
				x: badge.x - col,
				y: badge.y - row,
				size: badge.radius * 2
			};
		})
	);

	/** Whether the marks have made their entrance, which they make once. */
	let entered = false;
	let running: Animation[] = [];

	const quiet = () => prefersReducedMotion.current || settings.current.animation === 'off';

	/** Plays the entrance, or a plain fade, on the marks as they show. */
	const enter: Attachment<HTMLElement> = (node) => {
		const animations = untrack(() => {
			if (entered || quiet()) {
				entered = true;
				return [node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DURATIONS.base })];
			}
			entered = true;
			const at = (ms: number) => ms / TOTAL_MS;
			const timing = { duration: TOTAL_MS, fill: 'backwards' } as const;
			return [...node.querySelectorAll<HTMLElement>('.mark')].flatMap((mark) => {
				const { x, y, size } = mark.dataset;
				// From the middle of the square to the corner, in the mark's own widths.
				const dx = ((0.5 - Number(x)) / Number(size)) * 100;
				const dy = ((0.5 - Number(y)) / Number(size)) * 100;
				const middle = (scale: number) => `translate(${dx}%, ${dy}%) scale(${scale})`;
				return [
					mark
						.querySelector('.light')!
						.animate(
							[
								{ opacity: 0 },
								{ opacity: 1, offset: at(IN_MS) },
								{ opacity: 1, offset: at(IN_MS + HOLD_MS) },
								{ opacity: 0 }
							],
							{ ...timing, easing: 'ease' }
						),
					mark.querySelector('.name')!.animate(
						[
							{ opacity: 0, transform: 'translateY(40%)', easing: 'ease-out' },
							{ opacity: 1, transform: 'none', offset: at(IN_MS) },
							{ opacity: 1, transform: 'none', offset: at(IN_MS + HOLD_MS), easing: 'ease-in' },
							{ opacity: 0, transform: 'scaleX(0)' }
						],
						timing
					),
					mark.querySelector('.disc')!.animate(
						[
							{ opacity: 0, transform: middle(0.4), easing: 'cubic-bezier(0.3, 1.6, 0.6, 1)' },
							{ opacity: 1, transform: middle(BIG), offset: at(IN_MS) },
							{ transform: middle(BIG), offset: at(IN_MS + HOLD_MS), easing: 'ease-in-out' },
							{ opacity: 1, transform: 'none' }
						],
						timing
					)
				];
			});
		});
		running = animations;
		return () => animations.forEach((a) => a.cancel());
	};

	// A flip moves the marks: one on its way to the corner goes straight there.
	$effect(() => {
		void orientation;
		return () => running.forEach((a) => a.finish());
	});
</script>

{#if showing && marks.length}
	<div class="result-marks" {@attach enter}>
		{#each marks as mark (mark.color)}
			<div
				class="mark {mark.tone}"
				style:left="{mark.col * 12.5}%"
				style:top="{mark.row * 12.5}%"
				data-x={mark.x}
				data-y={mark.y}
				data-size={mark.size}
			>
				<span class="light"></span>
				<span class="name" aria-hidden="true" class:below={mark.row === 0}>{mark.label}</span>
				<span
					class="disc"
					role="img"
					aria-label="{mark.color === 'white' ? 'White' : 'Black'}: {mark.label}"
					style:left="{mark.x * 100}%"
					style:top="{mark.y * 100}%"
					style:width="{mark.size * 100}%"
				>
					{#if 'icon' in mark.symbol}
						<Icon name={mark.symbol.icon} size="62%" fill />
					{:else}
						<span class="text">{mark.symbol.text}</span>
					{/if}
				</span>
			</div>
		{/each}
	</div>
{/if}

<style>
	.result-marks {
		position: absolute;
		top: 0;
		left: 0;
		z-index: var(--z-board-overlay);
		width: var(---cg-width, 100%);
		height: var(---cg-height, 100%);
		pointer-events: none;
	}

	.mark {
		--tone: var(--result-win);
		position: absolute;
		width: 12.5%;
		height: 12.5%;
	}

	.loss {
		--tone: var(--result-loss);
	}

	.draw {
		--tone: var(--result-draw);
	}

	/* The square lit in the mark's colour while the mark stands in its middle. */
	.light {
		position: absolute;
		inset: 0;
		background: color-mix(in srgb, var(--tone) 55%, transparent);
		opacity: 0;
	}

	/* The mark's name, on a white pill across the top edge of the square. */
	.name {
		position: absolute;
		top: 0;
		left: 50%;
		translate: -50% -50%;
		padding: 0.2em 0.65em;
		border-radius: var(--radius-full);
		background: var(--on-result);
		box-shadow: var(--result-shadow);
		color: var(--tone);
		font-family: var(--font-display);
		font-size: clamp(9px, 1.9cqw, 13px);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-none);
		white-space: nowrap;
		opacity: 0;
	}

	/* On the board's top row the name hangs from the square's bottom edge, inside the board. */
	.name.below {
		top: 100%;
	}

	.disc {
		position: absolute;
		display: grid;
		place-items: center;
		aspect-ratio: 1;
		translate: -50% -50%;
		border-radius: 50%;
		background: var(--tone);
		box-shadow:
			0 0 0 max(1px, 0.25cqw) var(--on-result),
			var(--result-shadow);
		color: var(--on-result);
	}

	.text {
		font-family: var(--font-display);
		font-size: clamp(8px, 1.7cqw, 13px);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-none);
	}
</style>
