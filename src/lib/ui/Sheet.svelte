<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconButton from './IconButton.svelte';

	interface Props {
		open: boolean;
		title: string;
		/** Called after the sheet closes, by the close button, Escape or a tap outside. */
		onclose?: () => void;
		children: Snippet;
	}

	let { open = $bindable(), title, onclose, children }: Props = $props();

	let dialog: HTMLDialogElement;

	$effect(() => {
		if (open && !dialog.open) {
			dialog.showModal();
			// The sheet takes focus itself, so its close button shows no focus ring on open.
			dialog.focus();
		}
		if (!open && dialog.open) dialog.close();
	});

	/** How far a finger has pulled the sheet down by its top, or null when nothing pulls. */
	let pull = $state<number | null>(null);
	let pullFrom = 0;
	const DISMISS_PX = 80;

	function grab(event: PointerEvent) {
		if (event.pointerType === 'mouse' || (event.target as Element).closest('button')) return;
		(event.currentTarget as Element).setPointerCapture(event.pointerId);
		pullFrom = event.clientY;
		pull = 0;
	}

	function drag(event: PointerEvent) {
		if (pull !== null) pull = Math.max(0, event.clientY - pullFrom);
	}

	function release() {
		if (pull === null) return;
		const dismiss = pull > DISMISS_PX;
		pull = null;
		if (dismiss) dialog.close();
	}
</script>

<dialog
	bind:this={dialog}
	class="sheet"
	tabindex="-1"
	aria-label={title}
	onclose={() => {
		// The close event arrives a task after closing, by which time a key may have reopened it.
		if (dialog.open) return;
		open = false;
		onclose?.();
	}}
	oncancel={() => (open = false)}
	onclick={(e) => e.target === dialog && dialog.close()}
>
	<div class="panel" class:pulled={pull !== null} style:translate={pull ? `0 ${pull}px` : null}>
		<div
			class="grip"
			role="presentation"
			onpointerdown={grab}
			onpointermove={drag}
			onpointerup={release}
			onpointercancel={release}
		>
			<span class="handle" aria-hidden="true"></span>
			<header>
				<h2>{title}</h2>
				<IconButton icon="close" label="Close" onclick={() => dialog.close()} />
			</header>
		</div>
		<div class="body">
			{@render children()}
		</div>
	</div>
</dialog>

<style>
	.sheet:focus {
		outline: none;
	}

	.sheet {
		position: fixed;
		inset: auto 0 0 0;
		width: 100%;
		max-width: 100%;
		max-height: min(0.88 * var(--app-height), 100%);
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text);
		overflow: visible;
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
		animation: fade var(--dur) var(--ease);
	}

	.panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		max-height: min(0.88 * var(--app-height), 100%);
		background: var(--surface);
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		box-shadow: var(--shadow-3);
		padding-bottom: var(--safe-bottom);
		animation: rise var(--dur-slow) var(--ease);
	}

	.panel:not(.pulled) {
		transition: translate var(--dur) var(--ease);
	}

	/* A finger on the top of the sheet pulls it down, and far enough closes it. */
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

	.body {
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0 var(--space-4) var(--space-4);
	}

	@media (min-width: 760px) {
		.sheet {
			inset: 0 0 0 auto;
			width: min(420px, 100vw);
			height: var(--app-height);
			max-height: var(--app-height);
		}

		.panel {
			height: 100%;
			max-height: none;
			border-radius: 0;
			animation-name: slide;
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

	@keyframes rise {
		from {
			translate: 0 100%;
		}
	}

	@keyframes slide {
		from {
			translate: 100% 0;
		}
	}
</style>
