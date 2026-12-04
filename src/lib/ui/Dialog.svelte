<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';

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

	$effect(() => {
		if (open && !dialog.open) {
			confirmed = false;
			dialog.showModal();
			dialog.focus();
		}
		if (!open && dialog.open) dialog.close();
	});

	function confirm() {
		confirmed = true;
		dialog.close();
	}
</script>

<dialog
	bind:this={dialog}
	class="dialog"
	tabindex="-1"
	aria-labelledby="{uid}-title"
	onclose={() => {
		// The close event arrives a task after closing, by which time a key may have reopened it.
		if (dialog.open) return;
		open = false;
		if (confirmed) onconfirm();
		else oncancel?.();
	}}
	oncancel={() => (open = false)}
	onclick={(e) => e.target === dialog && dialog.close()}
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
			<Button variant="ghost" onclick={() => dialog.close()}>{cancelLabel}</Button>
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
		animation: pop var(--dur) var(--ease);
	}

	.dialog::backdrop {
		background: var(--scrim);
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
</style>
