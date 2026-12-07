<script lang="ts">
	import { ICONS, type IconName } from './icons.ts';

	interface Props {
		name: IconName;
		size?: number | string;
		/** Draws the solid weight, for a control that is on or a primary action. */
		fill?: boolean;
		/** Read by screen readers. Without it the icon is decorative. */
		label?: string;
	}

	let { name, size = 20, fill = false, label }: Props = $props();
</script>

<svg
	class="icon"
	width={size}
	height={size}
	viewBox="0 0 256 256"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
>
	<path d={ICONS[name][fill ? 'fill' : 'bold']} fill="currentColor" />
</svg>

<style>
	.icon {
		flex: none;
		display: block;
	}
</style>
