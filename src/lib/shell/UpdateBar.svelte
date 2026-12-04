<!--
	Offers the new build once one waits to take over, at the foot of the screen: over the tab bar
	on a phone, in the corner on a desktop. Dismissed, it stays away until the next launch.
-->
<script lang="ts">
	import { fly } from 'svelte/transition';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { duration, easeIn, easeOut } from '#lib/ui/motion.ts';
	import { update } from './update.svelte.ts';

	let dismissed = $state(false);
</script>

{#if update.ready && !dismissed}
	<div
		class="update"
		role="status"
		in:fly={{ y: 16, duration: duration('base'), easing: easeOut }}
		out:fly={{ y: 16, duration: duration('base'), easing: easeIn }}
	>
		<p>
			<strong>{update.version ? `caissa ${update.version}` : 'A new version'}</strong>
			is ready.
		</p>
		<Button variant="primary" size="sm" icon="undo" onclick={() => update.reload()}>Reload</Button>
		<button type="button" class="close" aria-label="Not now" onclick={() => (dismissed = true)}>
			<Icon name="close" size={16} />
		</button>
	</div>
{/if}

<style>
	.update {
		position: fixed;
		inset: auto var(--space-4) calc(var(--tabbar-height) + var(--safe-bottom) + var(--space-2));
		z-index: var(--z-toast);
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-lg);
		background: var(--surface);
		box-shadow: var(--shadow-2);
	}

	p {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: var(--text-sm);
		color: var(--text-muted);
	}

	strong {
		color: var(--text);
	}

	.close {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		padding: 0;
		border: 0;
		border-radius: var(--radius-md);
		background: none;
		color: var(--text-muted);
	}

	@media (hover: hover) {
		.close:hover {
			background: var(--surface-2);
			color: var(--text);
		}
	}

	@media (min-width: 760px) {
		.update {
			inset: auto var(--space-5) var(--space-5) auto;
			max-width: 24rem;
		}
	}
</style>
