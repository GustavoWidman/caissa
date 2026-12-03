<script lang="ts">
	import { ICONS, type IconName } from './icons.ts';

	interface Props {
		name: IconName;
		size?: number | string;
		/** Read by screen readers. Without it the icon is decorative. */
		label?: string;
	}

	let { name, size = 20, label }: Props = $props();

	const path: string = $derived(ICONS[name]);
	const filled = $derived(path.startsWith('F'));
</script>

<svg
	class="icon"
	width={size}
	height={size}
	viewBox="0 0 24 24"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
>
	{#if filled}
		<path d={path.slice(1)} fill="currentColor" />
	{:else}
		<path
			class="stroke"
			d={path}
			fill="none"
			stroke="currentColor"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	{/if}
</svg>

<style>
	.icon {
		flex: none;
		display: block;
	}

	/* Heavier where a control has to read at a glance, such as a game's controls. */
	.stroke {
		stroke-width: var(--icon-stroke, 1.75);
	}
</style>
