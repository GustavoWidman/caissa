<!--
	Text with each piece letter of the moves it names drawn as a figurine. The letter stays in
	the text, out of sight, so the text reads, copies and is named as written.
-->
<script lang="ts">
	import type { Color } from '#lib/chess/types.ts';
	import { FIGURINES, FIGURINE_ASCENT, FIGURINE_DESCENT } from './figurines.ts';
	import { notation } from './notation.ts';

	interface Props {
		text: string;
		/** The colour of the first move, when the text doesn't number it. */
		color?: Color;
	}

	let { text, color }: Props = $props();

	const segments = $derived(notation(text, color));
	const height = FIGURINE_ASCENT + FIGURINE_DESCENT;
</script>

{#each segments as segment, i (i)}{#if segment.kind === 'text'}{segment.text}{:else}{@const glyph =
			FIGURINES[segment.piece][segment.color]}<span class="letter">{segment.piece}</span><svg
			class="figurine"
			aria-hidden="true"
			viewBox="0 0 {glyph.width} {height}"
			style:width="calc({glyph.width / FIGURINE_ASCENT} * var(--cap))"
			style:height="calc({height / FIGURINE_ASCENT} * var(--cap))"
			style:vertical-align="calc({-FIGURINE_DESCENT / FIGURINE_ASCENT} * var(--cap))"
		>
			<path d={glyph.d} />
		</svg>{/if}{/each}

<style>
	.figurine {
		/* The top of a capital letter, the height of a figurine over the baseline. */
		--cap: 0.71em;
		margin-right: 0.06em;
		fill: currentColor;
	}

	@supports (height: 1cap) {
		.figurine {
			--cap: 1cap;
		}
	}

	/*
	 * Inline and out of sight. Text out of the flow, or in a box of its own, would read as a word
	 * apart, as "N f3".
	 */
	.letter {
		font-size: 0;
	}
</style>
