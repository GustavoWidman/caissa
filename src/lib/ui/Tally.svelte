<!--
	@component
	A number that settles on a new value over `--dur-data` rather than jumping to it. The first
	value shows as it is, and only values the number has held are counted between.
-->
<script lang="ts">
	import { Tween } from 'svelte/motion';
	import { duration, easeOut } from './motion.ts';

	interface Props {
		value: number;
		/** Digits after the decimal point. */
		digits?: number;
	}

	let { value, digits = 0 }: Props = $props();

	const shown = Tween.of(() => value, { duration: () => duration('data'), easing: easeOut });
</script>

{shown.current.toFixed(digits)}
