<script lang="ts">
	import Board from '#lib/board/Board.svelte';
	import { START_FEN, outcomeOf, play, replay } from '#lib/chess/position.ts';
	import type { Fen, SquareName, Uci } from '#lib/chess/types.ts';

	let moves = $state<Uci[]>([]);
	const fens = $derived(replay(START_FEN, moves));
	const fen = $derived(fens.at(-1) as Fen);
	const last = $derived(moves.at(-1));
	const result = $derived(outcomeOf(fens));
</script>

<main>
	<Board
		{fen}
		orientation="white"
		movable={result ? null : 'both'}
		lastMove={last ? [last.slice(0, 2) as SquareName, last.slice(2, 4) as SquareName] : null}
		onmove={(uci) => {
			play(fen, uci);
			moves = [...moves, uci];
		}}
	/>
	{#if result}<p>{result.termination}</p>{/if}
</main>

<style>
	main {
		max-width: min(90vh, 640px);
		margin: 2rem auto;
	}
</style>
