<script lang="ts">
	import type { Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import IconButton from './IconButton.svelte';
	import { closeAfterExit } from './dialog.ts';

	interface Props {
		open: boolean;
		/** The sheet's name, and its heading unless `header` gives one. */
		title: string;
		/** A heading of its own beside the close button, such as a title with a face. */
		header?: Snippet;
		/** Called after the sheet closes, by the close button, Escape or a tap outside. */
		onclose?: () => void;
		children: Snippet;
	}

	let { open = $bindable(), title, header, onclose, children }: Props = $props();

	let dialog: HTMLDialogElement;
	/** Whether the sheet is on its way out, sliding away before it closes. */
	let closing = $state(false);

	$effect(() => {
		if (open) {
			if (dialog.open && !closing) return;
			// Opened anew, or again while on its way out, which took its focus.
			closing = false;
			pull = null;
			dialog.inert = false;
			if (!dialog.open) dialog.showModal();
			// The sheet takes focus itself, so its close button shows no focus ring on open.
			dialog.focus();
		} else if (dialog.open && !closing) {
			closing = true;
			closeAfterExit(dialog, () => !open);
		}
	});

	/** How far a finger has pulled the sheet down, or null when nothing pulls. */
	let pull = $state<number | null>(null);
	/** A sheet pulled this far down, in CSS pixels, closes when let go. */
	const DISMISS_PX = 80;
	/** So does one flicked down this fast, in CSS pixels per millisecond. */
	const FLICK = 0.5;
	/** How far a finger moves before the sheet tells a pull from a scroll or a tap. */
	const SLOP_PX = 6;
	/** How far back a finger's speed is measured, in milliseconds. */
	const SPEED_MS = 100;

	let panel: HTMLDivElement;
	let body: HTMLDivElement;

	/**
	 * A finger pulls the sheet down by its top, or by its content while the content is scrolled
	 * to its top, as an iOS sheet goes. Touch events, unlike pointer events, let the sheet keep a
	 * move from scrolling once it has taken it.
	 */
	$effect(() => {
		let finger: {
			id: number;
			x: number;
			y: number;
			/** Whether the finger pulls the sheet, scrolls or taps instead, or has yet to say. */
			pulls: boolean | null;
			samples: { y: number; t: number }[];
		} | null = null;

		const phone = matchMedia('(max-width: 759px)');
		const start = (event: TouchEvent) => {
			const touch = event.touches[0];
			// A wider screen's sheet stands at the side, and closes by its button or a tap beside it.
			if (event.touches.length !== 1 || !touch || closing || !phone.matches)
				return void (finger = null);
			const { identifier: id, clientX: x, clientY: y } = touch;
			finger = { id, x, y, pulls: null, samples: [{ y, t: event.timeStamp }] };
		};

		const move = (event: TouchEvent) => {
			const touch = finger && [...event.touches].find((t) => t.identifier === finger!.id);
			if (!finger || !touch || finger.pulls === false) return;
			const dx = touch.clientX - finger.x;
			const dy = touch.clientY - finger.y;
			if (finger.pulls === null) {
				if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return;
				const top = !body.contains(event.target as Node) || body.scrollTop <= 0;
				finger.pulls = dy > Math.abs(dx) && top;
				if (!finger.pulls) return;
				// The pull starts from here, so the sheet does not jump by the slop.
				finger.y = touch.clientY;
			}
			event.preventDefault();
			const t = event.timeStamp;
			finger.samples = [
				...finger.samples.filter((s) => t - s.t <= SPEED_MS),
				{ y: touch.clientY, t }
			];
			pull = Math.max(0, touch.clientY - finger.y);
		};

		const end = (event: TouchEvent) => {
			if (!finger || [...event.touches].some((t) => t.identifier === finger!.id)) return;
			const { pulls, samples } = finger;
			finger = null;
			if (!pulls || pull === null) return;
			const last = samples.at(-1)!;
			const first = samples.find((s) => last.t - s.t <= SPEED_MS) ?? last;
			const speed = last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
			// A sheet pulled far enough, or flicked down, slides away from where the finger left it.
			if (event.type !== 'touchcancel' && (pull > DISMISS_PX || (speed > FLICK && pull > 0)))
				open = false;
			else pull = null;
		};

		const stops = [
			on(panel, 'touchstart', start, { passive: true }),
			on(panel, 'touchmove', move, { passive: false }),
			on(panel, 'touchend', end),
			on(panel, 'touchcancel', end)
		];
		return () => stops.forEach((stop) => stop());
	});
</script>

<dialog
	bind:this={dialog}
	class="sheet"
	class:closing
	tabindex="-1"
	aria-label={title}
	aria-hidden={closing || undefined}
	inert={closing}
	onclose={() => {
		// The close event arrives a task after closing, by which time a key may have reopened it.
		if (dialog.open) return;
		closing = false;
		pull = null;
		open = false;
		onclose?.();
	}}
	oncancel={(e) => {
		e.preventDefault();
		open = false;
	}}
	onclick={(e) => {
		if (e.target === dialog) open = false;
	}}
>
	<div
		bind:this={panel}
		class="panel"
		class:pulled={pull !== null}
		style:translate={pull ? `0 ${pull}px` : null}
	>
		<div class="grip">
			<span class="handle" aria-hidden="true"></span>
			<header>
				{#if header}{@render header()}{:else}<h2>{title}</h2>{/if}
				<IconButton icon="close" label="Close" onclick={() => (open = false)} />
			</header>
		</div>
		<div class="body" bind:this={body}>
			{@render children()}
		</div>
	</div>
</dialog>

<style>
	.sheet:focus {
		outline: none;
	}

	/*
	 * The sheet stands on the on-screen keyboard while one is up, and keeps below the status bar
	 * in what the keyboard leaves.
	 */
	.sheet {
		--sheet-max: min(0.88 * var(--app-height), 100% - var(--keyboard) - var(--status-bar));
		position: fixed;
		inset: auto 0 var(--keyboard) 0;
		width: 100%;
		max-width: 100%;
		max-height: var(--sheet-max);
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text);
		overflow: visible;
		transition: bottom var(--dur) var(--ease-out);
	}

	/*
	 * The panel is a flex item of the open sheet, so it shrinks to the sheet's height and its body
	 * scrolls. A percentage of the sheet's height would not hold it: on a phone that height is the
	 * content's own.
	 */
	.sheet[open] {
		display: flex;
		flex-direction: column;
	}

	.sheet::backdrop {
		background: var(--scrim);
		animation: fade var(--dur-slow) var(--ease-out);
	}

	.closing::backdrop {
		animation: fade-out var(--dur) var(--ease-in) forwards;
	}

	.panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		max-height: min(0.88 * var(--app-height), 100%);
		background: var(--surface);
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		box-shadow: var(--shadow-3), var(--hairline);
		/* Clear of the home indicator, which the keyboard covers while it is up. */
		padding-bottom: max(0px, var(--safe-bottom) - var(--keyboard));
		animation: rise var(--dur-slow) var(--ease-slide);
	}

	.closing .panel {
		animation: sink var(--dur) var(--ease-in) forwards;
	}

	.panel:not(.pulled) {
		transition: translate var(--dur) var(--ease-out);
	}

	/* A finger on the top of the sheet pulls it down, and never scrolls the page. */
	.grip {
		display: flex;
		flex-direction: column;
		touch-action: none;
	}

	.handle {
		align-self: center;
		width: 2.5rem;
		height: 4px;
		margin-top: var(--space-2);
		border-radius: var(--radius-full);
		background: var(--border-strong);
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
	}

	header h2 {
		font-size: var(--text-xl);
	}

	.body {
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: thin;
		padding: 0 max(var(--space-4), var(--safe-right)) var(--space-4)
			max(var(--space-4), var(--safe-left));
	}

	@media (min-width: 760px) {
		.sheet {
			inset: 0 0 0 auto;
			width: min(420px, 100vw);
			height: calc(var(--app-height) - var(--keyboard));
			max-height: calc(var(--app-height) - var(--keyboard));
		}

		.panel {
			height: 100%;
			max-height: none;
			border-radius: 0;
			animation-name: slide;
		}

		.closing .panel {
			animation-name: slide-out;
		}

		.handle {
			display: none;
		}

		header {
			padding-top: var(--space-4);
		}
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
	}

	@keyframes fade-out {
		to {
			opacity: 0;
		}
	}

	@keyframes rise {
		from {
			translate: 0 100%;
		}
	}

	@keyframes sink {
		to {
			translate: 0 100%;
		}
	}

	@keyframes slide {
		from {
			translate: 100% 0;
		}
	}

	@keyframes slide-out {
		to {
			translate: 100% 0;
		}
	}
</style>
