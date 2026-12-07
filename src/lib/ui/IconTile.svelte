<script lang="ts" module>
	/** The colours a tile comes in, each a `--tile-*` token of src/app.css. */
	export type Tint =
		'green' | 'blue' | 'teal' | 'orange' | 'red' | 'purple' | 'pink' | 'yellow' | 'grey';
</script>

<script lang="ts">
	import Icon from './Icon.svelte';
	import type { IconName } from './icons.ts';

	interface Props {
		icon: IconName;
		tint: Tint;
		/** The tile's width and height in pixels. */
		size?: number;
	}

	let { icon, tint, size = 30 }: Props = $props();
</script>

<!-- A solid glyph on a coloured tile, as a phone's settings mark each row. -->
<span class="tile" style:--size="{size}px" style:--tint="var(--tile-{tint})" aria-hidden="true">
	<Icon name={icon} size={Math.round(size * 0.62)} fill />
</span>

<style>
	.tile {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: var(--size);
		height: var(--size);
		border-radius: calc(var(--size) * 0.24);
		background-color: var(--tint);
		box-shadow: var(--tile-shadow);
		color: var(--on-tile);
	}
</style>
