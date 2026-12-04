<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import { closeAfterExit } from './dialog.ts';

	interface Props {
		open: boolean;
		title: string;
		confirmLabel: string;
		cancelLabel?: string;
		/** Colours the confirm button for a destructive action. */
		danger?: boolean;
		onconfirm: () => void;
		oncancel?: () => void;
		/** The body text. */
		children?: Snippet;
	}

	let {
		open = $bindable(),
		title,
		confirmLabel,
		cancelLabel = 'Cancel',
		danger = false,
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
			dialog.focus();
		} else if (dialog.open && !closing) {
			closing = true;
			closeAfterExit(dialog, () => !open);
		}
	});

	function confirm() {
		confirmed = true;
		open = false;
	}
</script>

<dialog
	bind:this={dialog}
	class="dialog"
	class:closing
	tabindex="-1"
	aria-labelledby="{uid}-title"
	aria-hidden={closing || undefined}
	inert={closing}
	onclose={() => {
		// The close event arrives a task after closing, by which time a key may have reopened it.
		if (dialog.open) return;
		closing = false;
		open = false;
		if (confirmed) onconfirm();
		else oncancel?.();
	}}
	oncancel={(e) => {
		e.preventDefault();
		open = false;
	}}
	onclick={(e) => {
		if (e.target === dialog) open = false;
	}}
	onkeydown={(e) => {
		if (e.key === 'Enter' && e.target === dialog) {
			e.preventDefault();
			confirm();
		}
	}}
>
	<div class="panel">
		<h2 id="{uid}-title">{title}</h2>
		{#if children}<div class="body">{@render children()}</div>{/if}
		<div class="actions">
			<Button variant="ghost" onclick={() => (open = false)}>{cancelLabel}</Button>
			<Button variant={danger ? 'danger-solid' : 'primary'} onclick={confirm}>
				{confirmLabel}
			</Button>
		</div>
	</div>
</dialog>

<style>
	.dialog {
		width: min(400px, calc(100vw - 2rem));
		padding: 0;
		border: 0;
		border-radius: var(--radius-lg);
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow-3);
	}

	.dialog:focus {
		outline: none;
	}

	.dialog[open] {
		animation: pop var(--dur) var(--ease-out);
	}

	.dialog::backdrop {
		background: var(--scrim);
		animation: fade var(--dur) var(--ease-out);
	}

	.dialog.closing {
		animation: pop-out var(--dur-fast) var(--ease-in) forwards;
	}

	.closing::backdrop {
		animation: fade-out var(--dur-fast) var(--ease-in) forwards;
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-5);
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

	@keyframes pop-out {
		to {
			opacity: 0;
			translate: 0 4px;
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
