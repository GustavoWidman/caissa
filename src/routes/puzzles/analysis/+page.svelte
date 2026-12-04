<!-- The analysis board pushed over a puzzle, whose Back returns to that puzzle as it was left. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Analysis from '../../analysis/Analysis.svelte';

	const puzzle = page.url.searchParams.get('puzzle');
	const parent = puzzle
		? `${resolve('/puzzles/solve')}?${new URLSearchParams({ puzzle })}`
		: resolve('/puzzles/solve');
</script>

<Analysis {parent} />
