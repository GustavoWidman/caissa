<script lang="ts">
	import { cubicOut } from 'svelte/easing';
	import { Tween, prefersReducedMotion } from 'svelte/motion';

	interface Props {
		value: number;
		decimals?: number;
	}

	let { value, decimals = 0 }: Props = $props();

	const shown = new Tween(0, { easing: cubicOut });

	$effect(() => {
		void shown.set(value, { duration: prefersReducedMotion.current ? 0 : 600 });
	});
</script>

{shown.current.toFixed(decimals)}
