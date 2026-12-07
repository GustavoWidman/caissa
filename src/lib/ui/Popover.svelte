<!--
	@component
	A small question to confirm or cancel, standing by the control that asked it rather than in
	the middle of a dimmed screen: over the control where there is room, else under it.

	It is a dialog to assistive technology, and takes the focus as it opens, so Enter confirms,
	Tab reaches its buttons, and Escape, a press anywhere else or Cancel puts it away and hands
	the focus back. Keys pressed in it go no further, so a screen's shortcuts wait while it is up.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import { duration } from './motion.ts';

	interface Props {
		open: boolean;
		/** The question, which names the popover. */
		title: string;
		/** The control it stands by. Without one on screen, it stands over the screen's foot. */
		anchor: () => Element | null;
		confirmLabel: string;
		cancelLabel?: string;
		/** Colours the confirm button for a destructive action. */
		danger?: boolean;
		/** Called as it closes by its confirm button. */
		onconfirm: () => void;
		/** More about the question, under it. */
		children?: Snippet;
	}

	let {
		open = $bindable(),
		title,
		anchor,
		confirmLabel,
		cancelLabel = 'Cancel',
		danger = false,
		onconfirm,
		children
	}: Props = $props();

	const uid = $props.id();
	/** The room kept between the popover and its control, and the edges of the screen. */
	const GAP = 8;

	let panel: HTMLDivElement;
	let at = $state({ left: 0, top: 0, below: false });
	/** Whether it is on its way out, fading before it hides: no longer read, focused or pressed. */
	let closing = $state(false);
	/** What had the focus before it opened, to hand it back to when there is no control. */
	let before: HTMLElement | null = null;

	/** The box it stands by: the control's, or the foot of the screen's when that is hidden. */
	function target(): DOMRect {
		const box = anchor()?.getBoundingClientRect();
		if (box && box.width && box.height) return box;
		const foot = document.querySelector('[data-region="controls"]')?.getBoundingClientRect();
		return foot ?? new DOMRect(innerWidth / 2, innerHeight, 0, 0);
	}

	function place() {
		const box = target();
		const { offsetWidth: width, offsetHeight: height } = panel;
		const below = box.top - GAP - height < GAP;
		const left = Math.min(
			Math.max(GAP, box.left + box.width / 2 - width / 2),
			innerWidth - width - GAP
		);
		at = { left, top: below ? box.bottom + GAP : box.top - GAP - height, below };
	}

	function close() {
		open = false;
	}

	function confirm() {
		open = false;
		onconfirm();
	}

	$effect(() => {
		if (!open) {
			if (!panel.matches(':popover-open') || closing) return;
			closing = true;
			const focused = document.activeElement;
			if (focused instanceof HTMLElement && panel.contains(focused)) {
				const back = (anchor() as HTMLElement | null) ?? before;
				if (back?.isConnected) back.focus({ preventScroll: true });
				else focused.blur();
			}
			// Timed rather than waiting on the fade, which a page out of sight never plays.
			setTimeout(() => {
				if (open) return;
				closing = false;
				panel.hidePopover();
			}, duration('exit'));
			return;
		}
		closing = false;
		const focused = document.activeElement;
		if (focused instanceof HTMLElement && !panel.contains(focused)) before = focused;
		if (!panel.matches(':popover-open')) panel.showPopover();
		place();
		panel.focus({ preventScroll: true });
		const away = (event: PointerEvent) => {
			const hit = event.target as Node;
			if (!panel.contains(hit) && !anchor()?.contains(hit)) close();
		};
		document.addEventListener('pointerdown', away, true);
		addEventListener('resize', place);
		return () => {
			document.removeEventListener('pointerdown', away, true);
			removeEventListener('resize', place);
		};
	});
</script>

<div
	bind:this={panel}
	class="popover"
	class:below={at.below}
	class:closing
	popover="manual"
	role="dialog"
	aria-labelledby="{uid}-title"
	aria-hidden={closing || undefined}
	inert={closing}
	tabindex="-1"
	style:left="{at.left}px"
	style:top="{at.top}px"
	onkeydown={(event) => {
		if (closing) return;
		event.stopPropagation();
		if (event.key === 'Escape') {
			event.preventDefault();
			close();
		} else if (event.key === 'Enter' && event.target === panel) {
			event.preventDefault();
			confirm();
		}
	}}
>
	<p class="title" id="{uid}-title">{title}</p>
	{#if children}<div class="body">{@render children()}</div>{/if}
	<div class="actions">
		<Button onclick={close}>{cancelLabel}</Button>
		<Button variant={danger ? 'danger-solid' : 'primary'} onclick={confirm}>{confirmLabel}</Button>
	</div>
</div>

<style>
	/*
	 * A small panel edged by a hairline, rising a little towards its control as it fades in and
	 * fading out quicker than it came.
	 */
	.popover {
		position: fixed;
		inset: auto;
		width: max-content;
		max-width: calc(100vw - 2 * var(--space-2));
		margin: 0;
		padding: var(--space-4);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		background: var(--popover);
		color: var(--text);
		box-shadow: var(--shadow-2);
		animation: rise var(--dur-slow) var(--ease-out);
	}

	.popover.below {
		animation-name: drop;
	}

	.popover:focus {
		outline: none;
	}

	.popover.closing {
		animation: leave var(--dur-exit) var(--ease-in) forwards;
	}

	.title {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-md);
		font-weight: var(--weight-bold);
		text-align: center;
	}

	.body {
		margin-top: var(--space-1);
		color: var(--text-muted);
		font-size: var(--text-sm);
		text-align: center;
	}

	.actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
		min-width: 15rem;
		margin-top: var(--space-3);
	}

	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 6px;
		}
	}

	@keyframes drop {
		from {
			opacity: 0;
			translate: 0 -6px;
		}
	}

	@keyframes leave {
		to {
			opacity: 0;
		}
	}
</style>
