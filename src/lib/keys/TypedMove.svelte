<script lang="ts">
	import Notation from '#lib/ui/Notation.svelte';
	import type { MoveTyping } from './shortcuts.svelte.ts';

	let { typing }: { typing: MoveTyping } = $props();

	const reading = $derived(typing.reading);
</script>

{#if typing.text}
	<div class="typed" aria-live="polite" aria-label="Typed move">
		<span class="text">{typing.text}</span>
		{#if reading?.kind === 'ambiguous'}
			<span class="note"><Notation text={reading.options.join(' or ')} /></span>
		{:else if reading?.kind === 'illegal'}
			<span class="note bad">No such move</span>
		{:else if reading?.kind === 'open' && reading.enter}
			<span class="note">Enter plays <Notation text={reading.enter.san} /></span>
		{/if}
	</div>
{/if}

<style>
	.typed {
		position: absolute;
		top: var(--space-3);
		left: 50%;
		z-index: var(--z-board-overlay);
		translate: -50% 0;
		display: inline-flex;
		align-items: baseline;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		box-shadow: var(--shadow-2);
		white-space: nowrap;
		pointer-events: none;
	}

	.text {
		font-family: var(--font-mono);
		font-weight: var(--weight-bold);
	}

	.note {
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.note.bad {
		color: var(--danger);
	}
</style>
