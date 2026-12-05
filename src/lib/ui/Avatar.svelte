<script lang="ts">
	import Face from '#lib/faces/Face.svelte';
	import type { FaceSpec, Mood } from '#lib/faces/render.ts';
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props {
		name: string;
		/** A bot's or the player's face. Without it, a neutral tile with the initial. */
		face?: FaceSpec | null;
		/** Without a face, the tile shows this rather than the initial, for what is not a person. */
		icon?: IconName;
		mood?: Mood;
		size?: number;
	}

	let { name, face, icon, mood = 'neutral', size = 40 }: Props = $props();

	const initial = $derived(name.trim().charAt(0).toUpperCase() || '?');
</script>

{#if face}
	<Face spec={face} {mood} {size} label={name} />
{:else}
	<span class="avatar" style:--size="{size}px" role="img" aria-label={name}>
		{#if icon}
			<Icon name={icon} size={Math.round(size * 0.55)} />
		{:else}
			<span aria-hidden="true">{initial}</span>
		{/if}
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
