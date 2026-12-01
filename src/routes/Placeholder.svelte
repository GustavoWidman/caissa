<script lang="ts">
	import Board from '#lib/board/Board.svelte';
	import { START_FEN } from '#lib/chess/position.ts';
	import Page from '#lib/ui/Page.svelte';

	interface Props {
		title: string;
	}

	let { title }: Props = $props();
</script>

<Page {title}>
	<div class="board">
		<Board fen={START_FEN} orientation="white" movable={null} />
	</div>
</Page>

<style>
	.board {
		width: min(100%, 32rem);
		margin: 0 auto;
	}
</style>
