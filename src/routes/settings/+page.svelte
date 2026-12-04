<script lang="ts">
	import { onMount } from 'svelte';
	import Board from '#lib/board/Board.svelte';
	import { marksToShapes } from '#lib/board/overlays.ts';
	import { keyName } from '#lib/board/drawing.ts';
	import { BOARD_THEMES, PIECE_SETS, loadPieceSet, pieceUrl } from '#lib/board/themes.ts';
	import { findMarks, type OverlayKind } from '#lib/chess/overlays.ts';
	import Face from '#lib/faces/Face.svelte';
	import { ownFaceSpec } from '#lib/faces/own.ts';
	import { OWN_HUES, ownProps, randomOwnFace } from '#lib/faces/pick.ts';
	import { FACE_PIECES, propFits, type FaceProp } from '#lib/faces/render.ts';
	import { play } from '#lib/chess/position.ts';
	import type { Fen, SquareName, Uci } from '#lib/chess/types.ts';
	import { playSound, soundForMove } from '#lib/sound/index.ts';
	import type { AssistKey, BoardThemeId, PieceSetId, Settings, Store } from '#lib/store/index.ts';
	import { ASSIST_KEYS } from '#lib/store/index.ts';
	import { DEFAULT_SETTINGS, settings } from '#lib/store/settings.svelte.ts';
	import { offlinePuzzles as offline } from '#lib/puzzles/offline.svelte.ts';
	import { VERSION, update } from '#lib/shell/update.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';
	import { session } from '#lib/sync/session.svelte.ts';
	import { getStore } from '../store.ts';
	import Account from './Account.svelte';

	const s = $derived(settings.current);
	const set = (patch: Partial<Omit<Settings, 'updatedAt'>>) => settings.update(patch);

	/** A piece set picked while its images load. The setting, and every board, follow once ready. */
	let pickedPieces = $state<PieceSetId | null>(null);

	async function pickPieces(pieces: PieceSetId) {
		pickedPieces = pieces;
		await loadPieceSet(pieces);
		if (pickedPieces !== pieces) return;
		set({ pieces });
		pickedPieces = null;
	}

	const SAMPLE = 'r2q1rk1/ppp2ppp/2np1n2/2b1p1B1/2B1P3/1PNP1N2/b1P2PPP/R2Q1RK1 b - - 0 10' as Fen;

	const OVERLAY_KINDS: readonly OverlayKind[] = ['undefended', 'pinned', 'checkable', 'trapped'];

	let fen = $state(SAMPLE);
	let lastMove = $state<[SquareName, SquareName] | null>(['b2', 'b3']);

	const atSample = $derived(fen === SAMPLE);
	const marks = $derived(
		atSample ? findMarks(SAMPLE, new Set(OVERLAY_KINDS.filter((kind) => s.assists[kind]))) : []
	);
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

	const DRAW_KEY_OPTIONS = [
		...(['alt', 'ctrl', 'shift', 'meta'] as const).map((value) => ({
			value,
			label: keyName(value)
		})),
		{ value: 'off', label: 'Off' }
	] as const;

	const PROP_NAMES: Readonly<Record<FaceProp, string>> = {
		roundGlasses: 'Round glasses',
		squareGlasses: 'Square glasses',
		monocle: 'Monocle',
		mustache: 'Mustache',
		beard: 'Beard',
		freckles: 'Freckles',
		beret: 'Beret',
		cap: 'Cap',
		headband: 'Headband',
		scarf: 'Scarf',
		bowTie: 'Bow tie',
		headphones: 'Headphones',
		earring: 'Earring',
		flower: 'Flower',
		laurel: 'Laurel'
	};
	const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
	const props = $derived(ownProps(s.face.piece));

	const THEME_OPTIONS = [
		{ value: 'system', label: 'System' },
		{ value: 'dark', label: 'Dark' },
		{ value: 'light', label: 'Light' }
	] as const;

	let store = $state<Store | null>(null);
	let storeChecked = $state(false);
	let status = $state('');
	let confirmErase = $state(false);
	/** Where erasing reaches, asked of a device that syncs. */
	let eraseReach = $state<'device' | 'everywhere'>('device');
	const linked = $derived(session.account.kind === 'linked');
	let fileInput: HTMLInputElement;

	onMount(async () => {
		void offline.check();
		store = await getStore();
		storeChecked = true;
	});

	const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1);
	const puzzleCount = new Intl.NumberFormat('en').format(offline.puzzles);
	const offlineNote = $derived.by(() => {
		const state = offline.state;
		switch (state.kind) {
			case 'downloading':
				return `${megabytes(state.saved)} of ${megabytes(offline.bytes)} MB`;
			case 'failed':
				return `Stopped at ${megabytes(state.saved)} of ${megabytes(offline.bytes)} MB`;
			case 'saved':
				return `${puzzleCount} puzzles saved on this device`;
			default:
				return `${puzzleCount} puzzles, ${megabytes(offline.bytes)} MB`;
		}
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
			const { games, puzzles } = await store.importAll(await file.text());
			const counted = (n: number, noun: string) => (n === 1 ? `1 ${noun}` : `${n} ${noun}s`);
			status = puzzles
				? `Imported ${counted(games, 'game')} and ${counted(puzzles, 'puzzle')}.`
				: `Imported ${counted(games, 'game')}.`;
		} catch {
			status = 'That file is not a caissa export.';
		}
		fileInput.value = '';
	}

	async function erase() {
		if (linked && eraseReach === 'device') {
			await session.eraseDevice();
			resetPreview();
			status = 'This device is erased and signed out.';
		} else await eraseAll();
	}

	async function eraseAll() {
		if (!store) return;
		const [games, puzzles] = await Promise.all([store.games.list(), store.puzzles.list()]);
		await Promise.all([
			...games.map((g) => store?.games.remove(g.id)),
			...puzzles.map((p) => store?.puzzles.remove(p.puzzle.id))
		]);
		const { updatedAt: _, ...defaults } = DEFAULT_SETTINGS;
		settings.update({ ...defaults, face: randomOwnFace() });
		resetPreview();
		status = 'All data erased.';
		void session.syncNow();
	}
</script>

<Page title="Settings" wide>
	<div class="layout">
		<aside class="preview">
			<div class="preview-board" class:with-eval={s.assists.evalBar}>
				{#if s.assists.evalBar}
					<EvalBar score={atSample ? { kind: 'cp', cp: 260 } : null} orientation="white" />
				{/if}
				<Board {fen} orientation="white" movable="both" {lastMove} {shapes} onmove={previewMove} />
			</div>
			<Button size="sm" variant="ghost" icon="undo" onclick={resetPreview} disabled={atSample}>
				Reset board
			</Button>
		</aside>

		<div class="groups">
			<section aria-labelledby="appearance">
				<h2 id="appearance">Appearance</h2>
				<div class="group">
					<div class="row">
						<span>Theme</span>
						<div class="control">
							<Segmented
								label="Theme"
								options={THEME_OPTIONS}
								value={s.theme}
								onchange={(theme) => set({ theme })}
							/>
						</div>
					</div>

					<div class="picker">
						<span id="board-label">Board</span>
						<div class="swatches" role="radiogroup" aria-labelledby="board-label">
							{#each Object.entries(BOARD_THEMES) as [id, theme] (id)}
								<button
									type="button"
									class="swatch"
									role="radio"
									aria-checked={s.board === id}
									onclick={() => set({ board: id as BoardThemeId })}
								>
									<svg class="checker" viewBox="0 0 2 2" aria-hidden="true">
										<rect width="2" height="2" fill={theme.light} />
										<path d="M1 0h1v1H1zM0 1h1v1H0z" fill={theme.dark} />
									</svg>
									<span>{theme.name}</span>
								</button>
							{/each}
						</div>
					</div>

					<div class="picker">
						<span id="pieces-label">Pieces</span>
						<div class="swatches" role="radiogroup" aria-labelledby="pieces-label">
							{#each Object.entries(PIECE_SETS) as [id, set] (id)}
								<button
									type="button"
									class="swatch"
									role="radio"
									aria-checked={(pickedPieces ?? s.pieces) === id}
									onclick={() => pickPieces(id as PieceSetId)}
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
				</div>
			</section>

			<section aria-labelledby="moves">
				<h2 id="moves">Moves</h2>
				<div class="group">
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
						label="Celebrate brilliant moves"
						checked={s.celebrateBrilliant}
						onchange={(celebrateBrilliant) => set({ celebrateBrilliant })}
					/>
					<Toggle
						label="Premoves"
						description="Queue moves during the opponent's turn."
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
					<Toggle
						label="Type moves with the keyboard"
						description={`Letter shortcuts then need ${keyName('alt')}.`}
						checked={s.typeMoves}
						onchange={(typeMoves) => set({ typeMoves })}
					/>
					<div class="row stacked">
						<span class="text">
							<span>Draw with left click while holding</span>
							<span class="description">
								On a right-drag the key picks a colour instead: Shift or Ctrl red, {keyName('alt')} or
								{keyName('meta')} blue.
							</span>
						</span>
						<Segmented
							label="Draw with left click while holding"
							options={DRAW_KEY_OPTIONS}
							value={s.drawKey}
							onchange={(drawKey) => set({ drawKey })}
						/>
					</div>
					<div class="row">
						<span>Animation</span>
						<div class="control">
							<Segmented
								label="Animation"
								options={ANIMATION_OPTIONS}
								value={s.animation}
								onchange={(animation) => set({ animation })}
							/>
						</div>
					</div>
				</div>
			</section>

			<section aria-labelledby="sound">
				<h2 id="sound">Sound</h2>
				<div class="group">
					<Toggle
						label="Sounds"
						checked={s.sound.enabled}
						onchange={(enabled) => set({ sound: { ...s.sound, enabled } })}
					/>
					<label class="row" class:muted={!s.sound.enabled}>
						<span>Volume</span>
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
				</div>
			</section>

			<section aria-labelledby="assists">
				<h2 id="assists">Assists in new games</h2>
				<div class="group">
					{#each ASSIST_KEYS as key (key)}
						<Toggle
							label={ASSIST_LABELS[key]}
							checked={s.assists[key]}
							onchange={(on) => set({ assists: { ...s.assists, [key]: on } })}
						/>
					{/each}
				</div>
			</section>

			<section aria-labelledby="profile">
				<h2 id="profile">Profile</h2>
				<div class="group">
					<label class="row">
						<span>Your name</span>
						<input
							class="text-input"
							type="text"
							maxlength="24"
							autocomplete="nickname"
							value={s.playerName}
							onchange={(e) => set({ playerName: e.currentTarget.value.trim() || 'You' })}
						/>
					</label>
					<div class="picker face-picker">
						<div class="face-head">
							<Face spec={ownFaceSpec(s.face)} size={56} />
							<span class="text">
								<span>Your face</span>
								<span class="description">Shown beside your name in games.</span>
							</span>
						</div>
						<span id="face-piece-label" class="sub">Piece</span>
						<div class="swatches" role="radiogroup" aria-labelledby="face-piece-label">
							{#each FACE_PIECES as piece (piece)}
								<button
									type="button"
									class="swatch"
									role="radio"
									aria-checked={s.face.piece === piece}
									onclick={() =>
										set({
											face: {
												...s.face,
												piece,
												prop: s.face.prop && propFits(s.face.prop, piece) ? s.face.prop : null
											}
										})}
								>
									<Face spec={ownFaceSpec({ ...s.face, piece })} size={36} />
									<span>{capital(piece)}</span>
								</button>
							{/each}
						</div>
						<span id="face-hue-label" class="sub">Colour</span>
						<div class="swatches hues" role="radiogroup" aria-labelledby="face-hue-label">
							{#each OWN_HUES as hue (hue)}
								<button
									type="button"
									class="hue"
									role="radio"
									aria-checked={s.face.hue === hue}
									aria-label="Hue {hue}"
									style:--hue={hue}
									onclick={() => set({ face: { ...s.face, hue } })}
								></button>
							{/each}
						</div>
						<span id="face-prop-label" class="sub">Extra</span>
						<div class="swatches" role="radiogroup" aria-labelledby="face-prop-label">
							<button
								type="button"
								class="swatch"
								role="radio"
								aria-checked={s.face.prop === null}
								onclick={() => set({ face: { ...s.face, prop: null } })}
							>
								<Face spec={ownFaceSpec({ ...s.face, prop: null })} size={36} />
								<span>None</span>
							</button>
							{#each props as prop (prop)}
								<button
									type="button"
									class="swatch"
									role="radio"
									aria-checked={s.face.prop === prop}
									onclick={() => set({ face: { ...s.face, prop } })}
								>
									<Face spec={ownFaceSpec({ ...s.face, prop })} size={36} />
									<span>{PROP_NAMES[prop]}</span>
								</button>
							{/each}
						</div>
					</div>
				</div>
			</section>

			<Account />

			<section aria-labelledby="data">
				<h2 id="data">Data</h2>
				<div class="group">
					<div class="row">
						<span class="text">
							<span>Games and settings</span>
							<span class="description">
								{linked ? 'Synced with your other devices.' : 'Kept on this device only.'}
							</span>
						</span>
						<div class="buttons">
							<Button size="sm" onclick={exportData} disabled={!store}>Export</Button>
							<Button size="sm" onclick={() => fileInput.click()} disabled={!store}>Import</Button>
							<input
								bind:this={fileInput}
								type="file"
								accept="application/json,.json"
								hidden
								onchange={(e) => importData(e.currentTarget.files?.[0])}
							/>
						</div>
					</div>
					{#if offline.state.kind !== 'unsupported'}
						<div class="row">
							<span class="text">
								<span>Offline puzzles</span>
								<span class="description tabular">{offlineNote}</span>
							</span>
							{#if offline.state.kind === 'failed'}
								<Button size="sm" onclick={() => offline.download()}>Retry</Button>
							{:else if offline.state.kind !== 'saved'}
								<Button
									size="sm"
									onclick={() => offline.download()}
									disabled={offline.state.kind !== 'idle'}
								>
									Download
								</Button>
							{/if}
						</div>
					{/if}
					<div class="row">
						<span>Erase all data</span>
						<Button
							size="sm"
							variant="danger"
							onclick={() => {
								eraseReach = 'device';
								confirmErase = true;
							}}
							disabled={!store}
						>
							Erase
						</Button>
					</div>
				</div>
				{#if storeChecked && !store}
					<p class="note warn">This browser blocks storage, so nothing is saved.</p>
				{/if}
				{#if status}<p class="note" role="status">{status}</p>{/if}
			</section>

			<section aria-labelledby="about">
				<h2 id="about">About</h2>
				<div class="group">
					<div class="row">
						<span class="text">
							<span>Version</span>
							<span class="description tabular">
								caissa {VERSION}{#if update.ready}, {update.version ?? 'a newer one'} ready{/if}
							</span>
						</span>
						{#if update.ready}
							<Button size="sm" variant="primary" onclick={() => update.reload()}>Reload</Button>
						{/if}
					</div>
					<div class="row">
						<span class="text">
							<span>Source code</span>
							<span class="description">Free software under the GPL-3.0 or later.</span>
						</span>
						<a class="link" href="https://github.com/GustavoWidman/caissa">GitHub</a>
					</div>
					<div class="row">
						<span class="text">
							<span>Maia 3</span>
							<span class="description">
								The human-like bots' model, by the University of Toronto's CSSLab, under the
								AGPL-3.0.
							</span>
						</span>
						<a class="link" href="/maia/LICENSE.md">License</a>
					</div>
					<div class="row">
						<span class="text">
							<span>Lichess puzzles</span>
							<span class="description">
								The puzzles, from the Lichess puzzle database, in the public domain under CC0.
							</span>
						</span>
						<a class="link" href="/lichess-puzzles/LICENSE.md">License</a>
					</div>
					<div class="row">
						<span class="text">
							<span>Stockfish and piece sets</span>
							<span class="description">Stockfish is GPL-3.0; the piece sets carry their own.</span>
						</span>
						<a class="link" href="/pieces/LICENSES.md">Licenses</a>
					</div>
				</div>
			</section>
		</div>
	</div>
</Page>

<Dialog
	bind:open={confirmErase}
	title="Erase all data?"
	confirmLabel="Erase"
	danger
	onconfirm={erase}
>
	{#if linked}
		<div class="reach" role="radiogroup" aria-label="Erase from">
			<label class="choice">
				<input type="radio" name="reach" value="device" bind:group={eraseReach} />
				<span class="text">
					<span class="label">This device only</span>
					<span class="description">Signs it out. Your other devices keep everything.</span>
				</span>
			</label>
			<label class="choice">
				<input type="radio" name="reach" value="everywhere" bind:group={eraseReach} />
				<span class="text">
					<span class="label">Every device</span>
					<span class="description">Deletes your games and puzzles from the account too.</span>
				</span>
			</label>
		</div>
	{:else}
		Every game, puzzle and setting on this device is deleted. Export first to keep a copy.
	{/if}
</Dialog>

<style>
	.layout {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
	}

	.preview {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-2);
	}

	.preview-board {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		width: 100%;
	}

	.preview-board.with-eval {
		grid-template-columns: auto minmax(0, 1fr);
	}

	.groups {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
		min-width: 0;
	}

	section {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
	}

	h2 {
		padding-left: var(--space-4);
		font-size: var(--text-sm);
		color: var(--text-muted);
	}

	.group {
		display: flex;
		flex-direction: column;
		padding: 0 var(--space-4);
		border-radius: var(--radius-lg);
		background: var(--surface);
		min-width: 0;
	}

	.group > :global(* + *) {
		border-top: 1px solid var(--border);
	}

	.row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-2) var(--space-3);
		min-height: 3rem;
		padding: var(--space-2) 0;
	}

	.row > span {
		white-space: nowrap;
	}

	.stacked {
		flex-direction: column;
		align-items: stretch;
	}

	.stacked > span {
		white-space: normal;
	}

	.control {
		flex: none;
		margin-left: auto;
	}

	.text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	/* A label and its description wrap beside the row's control, not off the screen. */
	.row > .text {
		flex: 1 1 0;
		white-space: normal;
	}

	.description {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.link {
		flex: none;
		color: var(--primary);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.buttons {
		display: flex;
		gap: var(--space-2);
	}

	.muted {
		opacity: 0.5;
	}

	.picker {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-3) 0;
		min-width: 0;
	}

	.swatches {
		display: flex;
		gap: var(--space-2);
		margin: 0 calc(-1 * var(--space-4));
		padding: 2px var(--space-4);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-padding-inline: var(--space-4);
		scrollbar-width: none;
	}

	.swatches::-webkit-scrollbar {
		display: none;
	}

	.swatch {
		flex: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
		width: 4.5rem;
		padding: var(--space-2) 0 var(--space-1);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--surface-2);
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
		color: var(--text-muted);
		transition:
			background-color var(--dur-fast) var(--ease),
			color var(--dur-fast) var(--ease);
	}

	@media (hover: hover) {
		.swatch:hover {
			background: var(--surface-3);
			color: var(--text);
		}
	}

	.swatch[aria-checked='true'] {
		background: var(--surface-3);
		box-shadow: 0 0 0 2px var(--text);
		color: var(--text);
	}

	.checker {
		width: 2.25rem;
		height: 2.25rem;
		border-radius: var(--radius-sm);
	}

	.piece-pair {
		display: flex;
		height: 2.25rem;
		align-items: center;
	}

	.piece-pair img {
		width: 1.875rem;
		height: 1.875rem;
	}

	.piece-pair img + img {
		margin-left: -0.625rem;
	}

	.face-head {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.sub {
		margin-top: var(--space-1);
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.face-picker .swatch {
		width: 5rem;
	}

	.face-picker .swatch span {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.hue {
		flex: none;
		width: 2rem;
		height: 2rem;
		padding: 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: light-dark(oklch(0.56 0.075 var(--hue)), oklch(0.52 0.075 var(--hue)));
	}

	.hue[aria-checked='true'] {
		box-shadow:
			0 0 0 2px var(--surface),
			0 0 0 4px var(--text);
	}

	.hues {
		padding-block: 4px;
	}

	.slider {
		flex: 1 1 8rem;
		max-width: 16rem;
		min-width: 0;
		height: 1.5rem;
		appearance: none;
		-webkit-appearance: none;
		background: transparent;
		accent-color: var(--primary);
	}

	.slider::-webkit-slider-runnable-track {
		height: 4px;
		border-radius: 2px;
	}

	.slider::-webkit-slider-thumb {
		-webkit-appearance: none;
		width: 1rem;
		height: 1rem;
		margin-top: calc(2px - 0.5rem);
		border-radius: 50%;
		background: var(--thumb);
		box-shadow: 0 0 0 1px var(--border-strong);
	}

	.slider::-moz-range-track {
		height: 4px;
		border-radius: 2px;
		background: var(--track);
	}

	.slider::-moz-range-progress {
		height: 4px;
		border-radius: 2px;
		background: var(--primary);
	}

	.slider::-moz-range-thumb {
		width: 1rem;
		height: 1rem;
		border: 0;
		border-radius: 50%;
		background: var(--thumb);
		box-shadow: 0 0 0 1px var(--border-strong);
	}

	.text-input {
		flex: 1 1 8rem;
		max-width: 16rem;
		min-width: 0;
		height: 2.25rem;
		padding: 0 var(--space-3);
		border: 0;
		border-radius: var(--radius-sm);
		background: var(--surface-3);
		font-size: var(--text-md);
	}

	/* iOS zooms into a focused field set under 16px. */
	@media (max-width: 759px) {
		.text-input {
			font-size: var(--text-lg);
		}
	}

	.text-input:focus {
		outline: 2px solid var(--focus);
		outline-offset: 0;
	}

	.reach {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}

	.choice {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		padding: var(--space-3);
		border-radius: var(--radius-md);
		background: var(--surface-2);
		cursor: pointer;
	}

	.choice:has(input:checked) {
		box-shadow: inset 0 0 0 2px var(--text);
	}

	.choice input {
		flex: none;
		margin: 3px 0 0;
		accent-color: var(--danger);
	}

	.choice .label {
		color: var(--text);
		font-weight: var(--weight-medium);
	}

	.note {
		padding-left: var(--space-4);
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.warn {
		color: var(--warning);
	}

	@media (min-width: 960px) {
		.layout {
			flex-direction: row-reverse;
			justify-content: flex-end;
			align-items: flex-start;
			gap: var(--space-8);
		}

		.groups {
			flex: 0 1 40rem;
		}

		.preview {
			flex: 0 0 22rem;
			position: sticky;
			top: var(--space-6);
		}
	}
</style>
