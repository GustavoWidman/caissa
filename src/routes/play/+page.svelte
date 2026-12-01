<script lang="ts">
	import Board from '#lib/board/Board.svelte';
	import { START_FEN } from '#lib/chess/position.ts';
	import Page from '#lib/ui/Page.svelte';
</script>

<Page title="Play" wide>
	<div class="board">
		<Board fen={START_FEN} orientation="white" movable={null} />
	</div>
</Page>

<style>
	.board {
		width: min(100%, 40rem, calc(100dvh - 9rem));
	}
</style>
