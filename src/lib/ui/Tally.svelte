<!--
	@component
	A number that settles on a new value over `--dur-data` rather than jumping to it. Until the
	value is known the number keeps its line blank; the first known value shows as it is, and
	only values the number has held are counted between.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { Tween } from 'svelte/motion';
	import { duration, easeOut } from './motion.ts';

	interface Props {
		/** Null until the value is known. */
		value: number | null;
		/** Digits after the decimal point. */
		digits?: number;
	}

	let { value, digits = 0 }: Props = $props();

	const shown = new Tween(untrack(() => value) ?? 0, {
		duration: () => duration('data'),
		easing: easeOut
	});
	let known = untrack(() => value !== null);
	$effect.pre(() => {
		if (value === null) return;
		void shown.set(value, known ? undefined : { duration: 0 });
		known = true;
	});
</script>

{#if value === null}&nbsp;{:else}{shown.current.toFixed(digits)}{/if}
