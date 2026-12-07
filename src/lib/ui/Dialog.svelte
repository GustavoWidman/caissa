<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import IconButton from './IconButton.svelte';
	import { closeAfterExit } from './dialog.ts';

	/** A question to confirm or cancel. */
	interface Confirm {
		confirmLabel: string;
		cancelLabel?: string;
		/** Colours the confirm button for a destructive action. */
		danger?: boolean;
		/**
		 * Takes a press of the confirm button itself: focus starts on cancel, and Enter alone does
		 * not confirm. For a question whose yes gives something away.
		 */
		deliberate?: boolean;
		/**
		 * Called as the dialog starts to close by its confirm button, so a dialog it opens takes
		 * over while this one leaves and the page stays dimmed between the two.
		 */
		onconfirm: () => void;
	}

	/** Content to read, closed by its close button. */
	interface Content {
		confirmLabel?: never;
		cancelLabel?: never;
		danger?: never;
		deliberate?: never;
		onconfirm?: never;
	}

	type Props = (Confirm | Content) & {
		open: boolean;
		/** The dialog's name, and its heading unless `header` gives one. */
		title: string;
		/** A heading of its own, such as a title with a face. */
		header?: Snippet;
		/**
		 * How it comes in: rising a little into place, or dropping onto the page from above, as an
		 * announcement does.
		 */
		enter?: 'rise' | 'drop';
		/** Called after the dialog closes other than by its confirm button. */
		oncancel?: () => void;
		/** The body text of a question, or the content. */
		children?: Snippet;
	};

	let {
		open = $bindable(),
		title,
		header,
		enter = 'rise',
		confirmLabel,
		cancelLabel = 'Cancel',
		danger = false,
		deliberate = false,
		onconfirm,
		oncancel,
		children
	}: Props = $props();

	const uid = $props.id();
	let dialog: HTMLDialogElement;
	let confirmed = false;
	/** Whether the dialog is on its way out, fading before it closes. */
	let closing = $state(false);

	$effect(() => {
		if (open) {
			if (dialog.open && !closing) return;
			// Opened anew, or again while on its way out, which took its focus.
			confirmed = false;
			closing = false;
			dialog.inert = false;
			if (!dialog.open) dialog.showModal();
			if (deliberate) dialog.querySelector<HTMLElement>('[data-cancel]')?.focus();
			else dialog.focus();
		} else if (dialog.open && !closing) {
			closing = true;
			closeAfterExit(dialog, () => !open);
		}
	});

	function confirm() {
		if (!confirmLabel) return;
		confirmed = true;
		open = false;
		onconfirm?.();
	}
</script>

<dialog
	bind:this={dialog}
	class="dialog"
	class:drop={enter === 'drop'}
	class:closing
	tabindex="-1"
	aria-labelledby={header ? undefined : `${uid}-title`}
	aria-label={header ? title : undefined}
	aria-hidden={closing || undefined}
	inert={closing}
	onclose={() => {
		// The close event arrives a task after closing, by which time a key may have reopened it.
		if (dialog.open) return;
		closing = false;
		open = false;
		if (!confirmed) oncancel?.();
	}}
	oncancel={(e) => {
		e.preventDefault();
		open = false;
	}}
	onclick={(e) => {
		if (e.target === dialog) open = false;
	}}
	onkeydown={(e) => {
		if (e.key === 'Enter' && e.target === dialog && !deliberate) {
			e.preventDefault();
			confirm();
		}
	}}
>
	<div class="panel">
		<div class="head">
			{#if header}{@render header()}{:else}<h2 id="{uid}-title">{title}</h2>{/if}
			{#if !confirmLabel}
				<span class="close">
					<IconButton icon="close" label="Close" onclick={() => (open = false)} />
				</span>
			{/if}
		</div>
		{#if confirmLabel}
			{#if children}<div class="body">{@render children()}</div>{/if}
			<div class="actions">
				<Button variant="ghost" data-cancel onclick={() => (open = false)}>{cancelLabel}</Button>
				<Button variant={danger ? 'danger-solid' : 'primary'} onclick={confirm}>
					{confirmLabel}
				</Button>
			</div>
		{:else if children}
			{@render children()}
		{/if}
	</div>
</dialog>

<style>
	/*
	 * A panel over the dimmed page, edged by a hairline. It fades in over --dur-slow and out in
	 * --dur-exit, so it leaves faster than it came.
	 */
	.dialog {
		width: min(400px, calc(100vw - 2rem));
		padding: 0;
		border: 0;
		border-radius: var(--radius-lg);
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow-3), var(--hairline);
	}

	.dialog:focus {
		outline: none;
	}

	.dialog[open] {
		animation: pop var(--dur-slow) var(--ease-out);
	}

	.dialog.drop[open]:not(.closing) {
		animation-name: drop;
	}

	.dialog::backdrop {
		background: var(--scrim);
		animation: fade var(--dur-slow) var(--ease-out);
	}

	.dialog.closing {
		animation: fade-out var(--dur-exit) var(--ease-in) forwards;
	}

	.closing::backdrop {
		animation: fade-out var(--dur-exit) var(--ease-in) forwards;
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-6) var(--space-5) var(--space-5);
	}

	.head h2 {
		font-size: var(--text-xl);
	}

	.head {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.head > :global(:first-child) {
		flex: 1;
		min-width: 0;
	}

	/* The close button sits in the corner, as near the edges as the sheet's. */
	.close {
		align-self: flex-start;
		margin: calc(-1 * var(--space-3)) calc(-1 * var(--space-3)) 0 0;
	}

	.body {
		color: var(--text-muted);
		line-height: var(--leading-body);
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}

	@keyframes pop {
		from {
			opacity: 0;
			translate: 0 6px;
		}
	}

	@keyframes drop {
		from {
			opacity: 0;
			translate: 0 -12px;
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
</style>
