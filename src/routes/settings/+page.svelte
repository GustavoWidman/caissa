<script lang="ts">
	import { onMount } from 'svelte';
	import Board from '#lib/board/Board.svelte';
	import { marksToShapes, marksToSquareClasses } from '#lib/board/overlays.ts';
	import { BOARD_THEMES, PIECE_SETS, pieceUrl } from '#lib/board/themes.ts';
	import type { Mark } from '#lib/chess/overlays.ts';
	import { play } from '#lib/chess/position.ts';
	import type { Fen, SquareName, Uci } from '#lib/chess/types.ts';
	import { playSound, soundForMove } from '#lib/sound/index.ts';
	import type { AssistKey, BoardThemeId, PieceSetId, Settings, Store } from '#lib/store/index.ts';
	import { ASSIST_KEYS } from '#lib/store/index.ts';
	import { DEFAULT_SETTINGS, settings } from '#lib/store/settings.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';
	import { getStore } from '../store.ts';

	const s = $derived(settings.current);
	const set = (patch: Partial<Omit<Settings, 'updatedAt'>>) => settings.update(patch);

	/* Preview: White has just trapped the bishop on a2 with b3. */
	const SAMPLE = 'r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P3/1PNP1N2/b1P2PPP/R2Q1RK1 b - - 0 10' as Fen;
	const SAMPLE_MARKS: readonly Mark[] = [
		{ kind: 'undefended', square: 'a2', color: 'black', attacked: true },
		{ kind: 'trapped', square: 'a2', color: 'black' },
		{ kind: 'pinned', square: 'f6', color: 'black', by: 'g5', to: 'd8', absolute: false },
		{ kind: 'checkable', square: 'g8', color: 'black', checks: [{ from: 'c4', to: 'f7' }] },
		{ kind: 'checkable', square: 'g1', color: 'white', checks: [{ from: 'c5', to: 'f2' }] }
	];

	let fen = $state(SAMPLE);
	let lastMove = $state<[SquareName, SquareName] | null>(['b2', 'b3']);

	const atSample = $derived(fen === SAMPLE);
	const marks = $derived(atSample ? SAMPLE_MARKS.filter((m) => s.assists[m.kind]) : []);
	const shapes = $derived([
		...marksToShapes(marks),
		...(atSample && s.assists.annotations ? [annotationShape('b3', 'great')] : [])
	]);

	function previewMove(uci: Uci) {
		void playSound(soundForMove(fen, uci));
		fen = play(fen, uci);
		lastMove = [uci.slice(0, 2) as SquareName, uci.slice(2, 4) as SquareName];
	}

	function resetPreview() {
		fen = SAMPLE;
		lastMove = ['b2', 'b3'];
	}

	const ASSIST_LABELS: Readonly<Record<AssistKey, string>> = {
		evalBar: 'Evaluation bar',
		annotations: 'Move badges',
		undefended: 'Undefended pieces',
		pinned: 'Pinned pieces',
		checkable: 'Checkable king',
		trapped: 'Trapped pieces',
		coach: 'Coach',
		hints: 'Hints',
		takebacks: 'Takebacks'
	};

	const ANIMATION_OPTIONS = [
		{ value: 'off', label: 'Off' },
		{ value: 'fast', label: 'Fast' },
		{ value: 'normal', label: 'Normal' },
		{ value: 'slow', label: 'Slow' }
	] as const;

	const THEME_OPTIONS = [
		{ value: 'system', label: 'System' },
		{ value: 'dark', label: 'Dark' },
		{ value: 'light', label: 'Light' }
	] as const;

	let store = $state<Store | null>(null);
	let storeChecked = $state(false);
	let status = $state('');
	let confirmErase = $state(false);
	let fileInput: HTMLInputElement;

	onMount(async () => {
		store = await getStore();
		storeChecked = true;
	});

	async function exportData() {
		if (!store) return;
		const blob = new Blob([await store.exportAll()], { type: 'application/json' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `caissa-${new Date().toISOString().slice(0, 10)}.json`;
		a.click();
		URL.revokeObjectURL(a.href);
	}

	async function importData(file: File | undefined) {
		if (!store || !file) return;
		try {
			const { games } = await store.importAll(await file.text());
			status = games === 1 ? 'Imported 1 game.' : `Imported ${games} games.`;
		} catch {
			status = 'That file is not a caissa export.';
		}
		fileInput.value = '';
	}

	async function eraseAll() {
		if (!store) return;
		const games = await store.games.list();
		await Promise.all(games.map((g) => store?.games.remove(g.id)));
		const { updatedAt: _, ...defaults } = DEFAULT_SETTINGS;
		settings.update(defaults);
		resetPreview();
		status = 'All data erased.';
	}
</script>

<Page title="Settings" wide>
	<div class="layout">
		<aside class="preview">
			<div class="preview-board" class:with-eval={s.assists.evalBar}>
				{#if s.assists.evalBar}
					<EvalBar score={atSample ? { kind: 'cp', cp: 260 } : null} orientation="white" />
				{/if}
				<Board
					{fen}
					orientation="white"
					movable="both"
					{lastMove}
					{shapes}
					squareClasses={marksToSquareClasses(marks)}
					onmove={previewMove}
				/>
			</div>
			<Button size="sm" variant="ghost" icon="undo" onclick={resetPreview} disabled={atSample}>
				Reset board
			</Button>
		</aside>

		<div class="sections">
			<section class="card">
				<h2>Appearance</h2>
				<div class="row">
					<span class="row-label">Theme</span>
					<div class="row-control">
						<Segmented
							label="Theme"
							options={THEME_OPTIONS}
							value={s.theme}
							onchange={(theme) => set({ theme })}
						/>
					</div>
				</div>

				<div class="field">
					<span class="row-label">Board</span>
					<div class="swatches" role="radiogroup" aria-label="Board">
						{#each Object.entries(BOARD_THEMES) as [id, theme] (id)}
							<button
								type="button"
								class="swatch"
								role="radio"
								aria-checked={s.board === id}
								onclick={() => set({ board: id as BoardThemeId })}
							>
								<span
									class="checker"
									style:--light={theme.light}
									style:--dark={theme.dark}
									aria-hidden="true"
								></span>
								<span>{theme.name}</span>
							</button>
						{/each}
					</div>
				</div>

				<div class="field">
					<span class="row-label">Pieces</span>
					<div class="swatches pieces" role="radiogroup" aria-label="Pieces">
						{#each Object.entries(PIECE_SETS) as [id, set] (id)}
							<button
								type="button"
								class="swatch"
								role="radio"
								aria-checked={s.pieces === id}
								onclick={() => settings.update({ pieces: id as PieceSetId })}
							>
								<span class="piece-pair" aria-hidden="true">
									<img src={pieceUrl(id as PieceSetId, 'white', 'knight')} alt="" />
									<img src={pieceUrl(id as PieceSetId, 'black', 'queen')} alt="" />
								</span>
								<span>{set.name}</span>
							</button>
						{/each}
					</div>
				</div>

				<Toggle
					label="Coordinates"
					checked={s.coordinates}
					onchange={(coordinates) => set({ coordinates })}
				/>
			</section>

			<section class="card">
				<h2>Moves</h2>
				<Toggle
					label="Show legal moves"
					checked={s.showLegalMoves}
					onchange={(showLegalMoves) => set({ showLegalMoves })}
				/>
				<Toggle
					label="Highlight last move"
					checked={s.highlightLastMove}
					onchange={(highlightLastMove) => set({ highlightLastMove })}
				/>
				<Toggle
					label="Premoves"
					description="Queue a move during the opponent's turn."
					checked={s.premoves}
					onchange={(premoves) => set({ premoves })}
				/>
				<Toggle
					label="Always promote to a queen"
					checked={s.autoQueen}
					onchange={(autoQueen) => set({ autoQueen })}
				/>
				<Toggle
					label="Confirm before resigning"
					checked={s.confirmResign}
					onchange={(confirmResign) => set({ confirmResign })}
				/>
				<div class="row">
					<span class="row-label">Animation</span>
					<div class="row-control">
						<Segmented
							label="Animation"
							options={ANIMATION_OPTIONS}
							value={s.animation}
							onchange={(animation) => set({ animation })}
						/>
					</div>
				</div>
			</section>

			<section class="card">
				<h2>Sound</h2>
				<Toggle
					label="Sounds"
					checked={s.sound.enabled}
					onchange={(enabled) => set({ sound: { ...s.sound, enabled } })}
				/>
				<label class="row" class:muted={!s.sound.enabled}>
					<span class="row-label">Volume</span>
					<input
						class="slider"
						type="range"
						min="0"
						max="1"
						step="0.05"
						value={s.sound.volume}
						disabled={!s.sound.enabled}
						style:--fill="{s.sound.volume * 100}%"
						oninput={(e) => set({ sound: { ...s.sound, volume: Number(e.currentTarget.value) } })}
						onchange={() => playSound('move')}
					/>
				</label>
			</section>

			<section class="card">
				<h2>Assists in new games</h2>
				{#each ASSIST_KEYS as key (key)}
					<Toggle
						label={ASSIST_LABELS[key]}
						checked={s.assists[key]}
						onchange={(on) => set({ assists: { ...s.assists, [key]: on } })}
					/>
				{/each}
			</section>

			<section class="card">
				<h2>Profile</h2>
				<label class="row">
					<span class="row-label">Your name</span>
					<input
						class="text-input"
						type="text"
						maxlength="24"
						autocomplete="nickname"
						value={s.playerName}
						onchange={(e) => set({ playerName: e.currentTarget.value.trim() || 'You' })}
					/>
				</label>
			</section>

			<section class="card">
				<h2>Data</h2>
				<p class="note">Games and settings stay on this device.</p>
				{#if storeChecked && !store}
					<p class="note warn">This browser blocks storage, so nothing is saved.</p>
				{/if}
				<div class="actions">
					<Button icon="download" onclick={exportData} disabled={!store}>Export</Button>
					<Button icon="upload" onclick={() => fileInput.click()} disabled={!store}>Import</Button>
					<input
						bind:this={fileInput}
						type="file"
						accept="application/json,.json"
						hidden
						onchange={(e) => importData(e.currentTarget.files?.[0])}
					/>
				</div>
				<div class="danger-zone">
					<Button
						variant="danger"
						icon="trash"
						onclick={() => (confirmErase = true)}
						disabled={!store}
					>
						Erase all data
					</Button>
				</div>
				{#if status}<p class="status" role="status">{status}</p>{/if}
			</section>
		</div>
	</div>
</Page>

<Dialog
	bind:open={confirmErase}
	title="Erase all data?"
	confirmLabel="Erase"
	danger
	onconfirm={eraseAll}
>
	Every game and setting on this device is deleted. Export first to keep a copy.
</Dialog>

<style>
	.layout {
		display: grid;
		gap: var(--space-5);
	}

	.preview {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-2);
	}

	.preview-board {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		width: min(100%, 26rem);
	}

	.preview-board.with-eval {
		grid-template-columns: auto minmax(0, 1fr);
	}

	.sections {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		min-width: 0;
	}

	section {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: var(--space-4) var(--space-5);
	}

	section h2 {
		margin-bottom: var(--space-2);
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2) var(--space-4);
		min-height: 2.75rem;
	}

	.row-label {
		font-weight: 600;
	}

	.row-control {
		flex: 1 0 15rem;
		max-width: 22rem;
		min-width: 0;
	}

	.muted {
		opacity: 0.5;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-2) 0;
	}

	.swatches {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
		gap: var(--space-2);
	}

	.swatch {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-2);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--surface-2);
		box-shadow: inset 0 0 0 1px var(--border);
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--text-muted);
		transition:
			box-shadow var(--dur-fast),
			color var(--dur-fast),
			scale var(--dur-fast) var(--ease);
	}

	.swatch:hover {
		color: var(--text);
	}

	.swatch:active {
		scale: 0.96;
	}

	.swatch[aria-checked='true'] {
		box-shadow: inset 0 0 0 2px var(--primary);
		color: var(--text);
	}

	.checker {
		width: 3rem;
		height: 3rem;
		border-radius: var(--radius-sm);
		background: repeating-conic-gradient(var(--dark) 0 25%, var(--light) 0 50%) 0 0 / 50% 50%;
	}

	.piece-pair {
		display: flex;
		height: 3rem;
		align-items: center;
	}

	.piece-pair img {
		width: 2.25rem;
		height: 2.25rem;
	}

	.piece-pair img + img {
		margin-left: -0.75rem;
	}

	.slider {
		flex: 1 0 12rem;
		max-width: 22rem;
		min-width: 0;
		height: 1.5rem;
		appearance: none;
		-webkit-appearance: none;
		background: transparent;
		accent-color: var(--primary);
	}

	.slider::-webkit-slider-runnable-track {
		height: 6px;
		border-radius: 3px;
		background: linear-gradient(to right, var(--primary) var(--fill), var(--surface-3) var(--fill));
	}

	.slider::-webkit-slider-thumb {
		-webkit-appearance: none;
		width: 1.25rem;
		height: 1.25rem;
		margin-top: calc(3px - 0.625rem);
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.4);
	}

	.slider::-moz-range-track {
		height: 6px;
		border-radius: 3px;
		background: var(--surface-3);
	}

	.slider::-moz-range-progress {
		height: 6px;
		border-radius: 3px;
		background: var(--primary);
	}

	.text-input {
		flex: 1 0 12rem;
		max-width: 22rem;
		min-width: 0;
		height: 2.5rem;
		padding: 0 var(--space-3);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--surface-2);
		box-shadow: inset 0 0 0 1px var(--border-strong);
		font-size: var(--text-md);
	}

	.text-input:focus {
		outline: 2px solid var(--focus);
		outline-offset: 0;
	}

	.note {
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.warn {
		color: var(--warning);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}

	.danger-zone {
		margin-top: var(--space-4);
		padding-top: var(--space-4);
		border-top: 1px solid var(--border);
	}

	.status {
		margin-top: var(--space-3);
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	@media (min-width: 960px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
			align-items: start;
			gap: var(--space-8);
		}

		.preview {
			position: sticky;
			top: var(--space-8);
		}

		.preview-board {
			width: 100%;
		}
	}
</style>
