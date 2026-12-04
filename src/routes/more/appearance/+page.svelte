<script lang="ts">
	import { BOARD_THEMES, PIECE_SETS, loadPieceSet, pieceUrl } from '#lib/board/themes.ts';
	import type { BoardThemeId, PieceSetId } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Choices from '#lib/ui/Choices.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import Preview from '../Preview.svelte';
	import Screen from '../Screen.svelte';

	const s = $derived(settings.current);

	/** A piece set picked while its images load. The setting, and every board, follow once ready. */
	let pickedPieces = $state<PieceSetId | null>(null);

	async function pickPieces(pieces: PieceSetId) {
		pickedPieces = pieces;
		await loadPieceSet(pieces);
		if (pickedPieces !== pieces) return;
		settings.update({ pieces });
		pickedPieces = null;
	}

	const THEME_OPTIONS = [
		{ value: 'system', label: 'System' },
		{ value: 'dark', label: 'Dark' },
		{ value: 'light', label: 'Light' }
	] as const;

	const BOARDS = Object.entries(BOARD_THEMES).map(([value, theme]) => ({
		value: value as BoardThemeId,
		label: theme.name
	}));
	const PIECES = Object.entries(PIECE_SETS).map(([value, set]) => ({
		value: value as PieceSetId,
		label: set.name
	}));
</script>

{#snippet boardTile(choice: { value: BoardThemeId; label: string })}
	{@const theme = BOARD_THEMES[choice.value]}
	<span class="tile">
		<svg class="checker" viewBox="0 0 2 2" aria-hidden="true">
			<rect width="2" height="2" fill={theme.light} />
			<path d="M1 0h1v1H1zM0 1h1v1H0z" fill={theme.dark} />
		</svg>
		{choice.label}
	</span>
{/snippet}

{#snippet piecesTile(choice: { value: PieceSetId; label: string })}
	<span class="tile">
		<span class="pair" aria-hidden="true">
			<img src={pieceUrl(choice.value, 'white', 'knight')} alt="" />
			<img src={pieceUrl(choice.value, 'black', 'queen')} alt="" />
		</span>
		{choice.label}
	</span>
{/snippet}

<Screen title="Appearance">
	{#snippet preview()}<Preview />{/snippet}

	<List>
		<ListRow title="Theme">
			{#snippet trailing()}
				<Segmented
					label="Theme"
					options={THEME_OPTIONS}
					value={s.theme}
					onchange={(theme) => settings.update({ theme })}
				/>
			{/snippet}
		</ListRow>
		<Toggle
			label="Coordinates"
			checked={s.coordinates}
			onchange={(coordinates) => settings.update({ coordinates })}
		/>
	</List>

	<List>
		<ListRow title="Board" stacked>
			{#snippet trailing()}
				<div class="tiles boards">
					<Choices
						options={BOARDS}
						value={s.board}
						label="Board"
						onchange={(board) => settings.update({ board })}
						option={boardTile}
					/>
				</div>
			{/snippet}
		</ListRow>
		<ListRow title="Pieces" stacked>
			{#snippet trailing()}
				<div class="tiles">
					<Choices
						options={PIECES}
						value={pickedPieces ?? s.pieces}
						label="Pieces"
						onchange={pickPieces}
						option={piecesTile}
					/>
				</div>
			{/snippet}
		</ListRow>
	</List>
</Screen>

<style>
	.tiles {
		--columns: 3;
		--choice-padding: var(--space-2) var(--space-1);
		padding-bottom: var(--space-2);
	}

	.tile {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
		font-size: var(--text-sm);
	}

	.checker {
		width: 2.25rem;
		height: 2.25rem;
		border-radius: var(--radius-sm);
	}

	.pair {
		display: flex;
		align-items: center;
		height: 2.25rem;
	}

	.pair img {
		width: 1.875rem;
		height: 1.875rem;
	}

	.pair img + img {
		margin-left: -0.625rem;
	}

	.boards {
		--columns: 5;
	}

	@media (min-width: 560px) {
		.tiles:not(.boards) {
			--columns: 6;
		}
	}
</style>
