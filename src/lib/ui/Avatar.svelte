<script lang="ts">
	import Face from '#lib/faces/Face.svelte';
	import type { FaceSpec, Mood } from '#lib/faces/render.ts';

	interface Props {
		name: string;
		/** A bot's or the player's face. Without it, a neutral tile with the initial. */
		face?: FaceSpec | null;
		mood?: Mood;
		size?: number;
	}

	let { name, face, mood = 'neutral', size = 40 }: Props = $props();

	const initial = $derived(name.trim().charAt(0).toUpperCase() || '?');
</script>

{#if face}
	<Face spec={face} {mood} {size} label={name} />
{:else}
	<span class="avatar" style:--size="{size}px" role="img" aria-label={name}>
		<span aria-hidden="true">{initial}</span>
	</span>
{/if}

<style>
	.avatar {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: var(--size);
		height: var(--size);
		border-radius: var(--radius-sm);
		background: var(--surface-3);
		color: var(--text-muted);
		font-size: calc(var(--size) * 0.45);
		font-weight: var(--weight-medium);
		line-height: var(--leading-none);
	}
</style>
