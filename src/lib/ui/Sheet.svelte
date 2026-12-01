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
		if (open && !dialog.open) dialog.showModal();
		if (!open && dialog.open) dialog.close();
	});
</script>

<dialog
	bind:this={dialog}
	class="sheet"
	aria-label={title}
	onclose={() => {
		open = false;
		onclose?.();
	}}
	onclick={(e) => e.target === dialog && dialog.close()}
>
	<div class="panel">
		<span class="handle" aria-hidden="true"></span>
		<header>
			<h2>{title}</h2>
			<IconButton icon="close" label="Close" onclick={() => dialog.close()} />
		</header>
		<div class="body">
			{@render children()}
		</div>
	</div>
</dialog>

<style>
	.sheet {
		position: fixed;
		inset: auto 0 0 0;
		width: 100%;
		max-width: 100%;
		max-height: min(88dvh, 100%);
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text);
		overflow: visible;
	}

	.sheet::backdrop {
		background: rgb(0 0 0 / 0.5);
		animation: fade var(--dur) var(--ease);
	}

	.panel {
		display: flex;
		flex-direction: column;
		max-height: min(88dvh, 100%);
		background: var(--surface);
		border-radius: var(--radius-xl) var(--radius-xl) 0 0;
		box-shadow: var(--shadow-3);
		padding-bottom: var(--safe-bottom);
		animation: rise var(--dur-slow) var(--ease);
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
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-5);
	}

	.body {
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 0 var(--space-5) var(--space-5);
	}

	@media (min-width: 760px) {
		.sheet {
			inset: 0 0 0 auto;
			width: min(420px, 100vw);
			height: 100dvh;
			max-height: 100dvh;
		}

		.panel {
			height: 100%;
			max-height: none;
			border-radius: var(--radius-xl) 0 0 var(--radius-xl);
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
