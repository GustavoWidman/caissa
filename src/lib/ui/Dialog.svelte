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
		}
		if (!open && dialog.open) dialog.close();
	});
</script>

<dialog
	bind:this={dialog}
	class="dialog"
	aria-labelledby="{uid}-title"
	onclose={() => {
		open = false;
		if (confirmed) onconfirm();
		else oncancel?.();
	}}
	onclick={(e) => e.target === dialog && dialog.close()}
>
	<div class="panel">
		<h2 id="{uid}-title">{title}</h2>
		{#if children}<div class="body">{@render children()}</div>{/if}
		<div class="actions">
			<Button variant="ghost" onclick={() => dialog.close()}>{cancelLabel}</Button>
			<Button
				variant={danger ? 'danger' : 'primary'}
				onclick={() => {
					confirmed = true;
					dialog.close();
				}}
			>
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
		border-radius: var(--radius-xl);
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow-3);
	}

	.dialog[open] {
		animation: pop var(--dur) var(--ease-spring);
	}

	.dialog::backdrop {
		background: rgb(0 0 0 / 0.55);
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-6);
	}

	.body {
		color: var(--text-muted);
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
			scale: 0.95;
		}
	}
</style>
