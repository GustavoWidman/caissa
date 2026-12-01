<script lang="ts">
	import type { Outcome } from './games.ts';

	interface Props {
		outcome: Outcome;
	}

	let { outcome }: Props = $props();

	const LABEL: Readonly<Record<Outcome, string>> = {
		won: 'Won',
		lost: 'Lost',
		draw: 'Draw',
		unfinished: 'Unfinished'
	};
</script>

<span class="result {outcome}"><span class="dot" aria-hidden="true"></span>{LABEL[outcome]}</span>

<style>
	.result {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
	}

	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--text-faint);
	}

	.won .dot {
		background: var(--primary);
	}

	.lost .dot {
		background: var(--danger);
	}

	.unfinished .dot {
		background: none;
		box-shadow: inset 0 0 0 1.5px var(--text-faint);
	}
</style>
