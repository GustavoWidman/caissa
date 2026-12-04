<script lang="ts">
	import { onMount } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery, SvelteMap } from 'svelte/reactivity';
	import { slide } from 'svelte/transition';
	import type { DrawShape } from '@lichess-org/chessground/draw';
	import type { Key } from '@lichess-org/chessground/types';
	import { page } from '$app/state';
	import TreeMoves from '#lib/analysis/TreeMoves.svelte';
	import { downloadText } from '#lib/analysis/files.ts';
	import { other, sanLine, signedScore } from '#lib/analysis/format.ts';
	import {
		ROOT,
		addMove,
		deleteNode,
		isMainline,
		lineFrom,
		nodeOf,
		pathTo,
		promote,
		rootOf,
		treeFrom,
		type MoveTree,
		type NodeId,
		type TreeNode
	} from '#lib/analysis/tree.ts';
	import Board from '#lib/board/Board.svelte';
	import { marksToShapes } from '#lib/board/overlays.ts';
	import { loadOpeningBook, type OpeningBook } from '#lib/chess/openings.ts';
	import { findMarks, type OverlayKind } from '#lib/chess/overlays.ts';
	import { fromPgn, lineToPgn, pgnErrorMessage } from '#lib/chess/pgn.ts';
	import { START_FEN, isUci, parseFenText } from '#lib/chess/position.ts';
	import type { Color, Evaluation, Fen, SquareName, Uci } from '#lib/chess/types.ts';
	import { createEngine, type Engine } from '#lib/engine/index.ts';
	import TypedMove from '#lib/keys/TypedMove.svelte';
	import { MoveTyping, useShortcuts } from '#lib/keys/shortcuts.svelte.ts';
	import { judgeMove, type MoveClass } from '#lib/review/index.ts';
	import type { GameId } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import OpeningName from '#lib/ui/OpeningName.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';
	import { getStore } from '../store.ts';

	type Aid = OverlayKind | 'annotations';

	const AIDS: readonly { readonly key: Aid; readonly label: string }[] = [
		{ key: 'annotations', label: 'Move badges' },
		{ key: 'undefended', label: 'Undefended' },
		{ key: 'pinned', label: 'Pinned' },
		{ key: 'checkable', label: 'Checkable' },
		{ key: 'trapped', label: 'Trapped' }
	];

	const LINE_OPTIONS = [
		{ value: '1', label: '1 line' },
		{ value: '2', label: '2 lines' },
		{ value: '3', label: '3 lines' }
	] as const;

	const phone = new MediaQuery('(max-width: 759px)');

	let tree = $state.raw<MoveTree>(treeFrom(START_FEN));
	let selected = $state<NodeId>(ROOT);
	let orientation = $state<Color>('white');
	let drawMode = $state(false);
	let engineOn = $state(true);
	let lineCount = $state<'1' | '2' | '3'>('2');
	let aids = $state<Record<Aid, boolean>>({
		annotations: true,
		undefended: settings.current.assists.undefended,
		pinned: settings.current.assists.pinned,
		checkable: settings.current.assists.checkable,
		trapped: settings.current.assists.trapped
	});
	let loadOpen = $state(false);
	let loadText = $state('');
	let loadError = $state('');
	let book = $state.raw<OpeningBook | null>(null);

	const evals = new SvelteMap<Fen, Evaluation>();
	let live = $state.raw<Evaluation | null>(null);
	let engine: Promise<Engine> | undefined;

	const node = $derived(nodeOf(tree, selected));
	const line = $derived(pathTo(tree, selected).map((n) => n.fen));
	const evaluation = $derived(live?.fen === node.fen ? live : (evals.get(node.fen) ?? null));
	const lastMove = $derived(
		node.move
			? ([node.move.uci.slice(0, 2), node.move.uci.slice(2, 4)] as [SquareName, SquareName])
			: null
	);

	function record(result: Evaluation) {
		const known = evals.get(result.fen);
		if (!known || result.depth >= known.depth) evals.set(result.fen, result);
	}

	$effect(() => {
		if (!engineOn) return;
		const fen = node.fen;
		const multiPv = Number(lineCount);
		const controller = new AbortController();
		live = null;
		void (async () => {
			engine ??= createEngine();
			const ready = await engine;
			if (controller.signal.aborted) return;
			const result = await ready
				.search(
					{ fen, limit: { kind: 'infinite' }, multiPv },
					{
						signal: controller.signal,
						onUpdate: (update) => {
							if (controller.signal.aborted) return;
							live = update;
							record(update);
						}
					}
				)
				.catch(() => null);
			if (result && !controller.signal.aborted) {
				live = result;
				record(result);
			}
		})();
		return () => controller.abort();
	});

	onMount(() => {
		void loadOpeningBook().then((b) => (book = b));
		void openFromUrl();
		return () => void engine?.then((e) => e.dispose());
	});

	async function openFromUrl() {
		const params = page.url.searchParams;
		const fen = params.get('fen');
		const gameId = params.get('game');
		if (fen) {
			const parsed = parseFenText(fen);
			if (!parsed) return;
			// `moves` plays a line from the position, comma-separated UCI, and selects its end.
			const moves = (params.get('moves') ?? '').split(',').filter(isUci);
			const tree = (() => {
				try {
					return treeFrom(parsed, moves);
				} catch {
					return treeFrom(parsed);
				}
			})();
			setTree(tree, lineFrom(tree, ROOT).at(-1)!.id);
			if (params.get('orientation') === 'black') orientation = 'black';
			return;
		}
		if (!gameId) return;
		const store = await getStore();
		const [game, analysis] = await Promise.all([
			store?.games.get(gameId as GameId),
			store?.analyses.get(gameId as GameId)
		]);
		if (!game) return;
		for (const known of analysis?.evals ?? []) record(known);
		const next = treeFrom(game.startFen, game.moves);
		const line = lineFrom(next, ROOT);
		const ply = Math.max(
			0,
			Math.min(line.length - 1, Number(params.get('ply') ?? line.length - 1))
		);
		setTree(next, line[ply]!.id);
		orientation = game.black.kind === 'human' && game.white.kind !== 'human' ? 'black' : 'white';
	}

	function setTree(next: MoveTree, at: NodeId = ROOT) {
		tree = next;
		selected = at;
	}

	function playMove(uci: Uci) {
		const added = addMove(tree, selected, uci);
		setTree(added.tree, added.id);
	}

	function step(delta: -1 | 1) {
		if (delta < 0 && node.move) selected = node.move.parent;
		if (delta > 0 && node.children[0]) selected = node.children[0];
	}

	const lineEnd = $derived(lineFrom(tree, selected).at(-1)!.id);

	function removeSelected() {
		if (!node.move) return;
		const parent = node.move.parent;
		setTree(deleteNode(tree, selected), parent);
	}

	function load(text: string) {
		const fen = parseFenText(text);
		if (fen) {
			setTree(treeFrom(fen));
			loadOpen = false;
			return;
		}
		const parsed = fromPgn(text);
		if (!parsed.ok) {
			loadError = pgnErrorMessage(parsed.error);
			return;
		}
		const next = treeFrom(parsed.game.startFen, parsed.game.moves);
		setTree(next, ROOT);
		loadOpen = false;
	}

	async function upload(file: File | undefined) {
		if (file) load(await file.text());
	}

	function classOf(at: TreeNode): MoveClass | null {
		if (!aids.annotations || !at.move || !book) return null;
		const parent = nodeOf(tree, at.move.parent);
		const before = evals.get(parent.fen);
		const after = evals.get(at.fen);
		if (!before || !after) return null;
		return judgeMove({
			fenBefore: parent.fen,
			uci: at.move.uci,
			before,
			after,
			book: book.isBook(at.fen),
			previous: parent.move?.uci
		}).class;
	}

	const kinds = $derived(
		new Set((['undefended', 'pinned', 'checkable', 'trapped'] as const).filter((k) => aids[k]))
	);
	const marks = $derived(findMarks(node.fen, kinds));
	const moveClass = $derived(node.move ? (classOf(node) ?? null) : null);
	const shapes = $derived.by((): DrawShape[] => {
		const out = marksToShapes(marks);
		const best = engineOn ? evaluation?.lines[0]?.pv[0] : undefined;
		if (best)
			out.push({ orig: best.slice(0, 2) as Key, dest: best.slice(2, 4) as Key, brush: 'best' });
		if (moveClass && node.move)
			out.push(annotationShape(node.move.uci.slice(2, 4) as SquareName, moveClass, orientation));
		return out;
	});

	function exportPgn() {
		const moves = pathTo(tree, lineEnd).flatMap((n) => (n.move ? [n.move.uci] : []));
		downloadText(
			'caissa-analysis.pgn',
			lineToPgn(rootOf(tree).fen, moves),
			'application/x-chess-pgn'
		);
	}

	const typing = new MoveTyping(() => node.fen, playMove);
	useShortcuts({
		screen: () => 'analysis',
		typing,
		actions: {
			back: { run: () => step(-1) },
			forward: { run: () => step(1) },
			start: { run: () => (selected = ROOT) },
			end: { run: () => (selected = lineEnd) },
			flip: { run: () => (orientation = other(orientation)) }
		}
	});
</script>

<svelte:head><title>Analysis · caissa</title></svelte:head>

<div class="analysis">
	<section class="stage" aria-label="Board">
		<div class="board-row">
			{#if engineOn}
				<div
					class="eval"
					transition:slide={{ duration: phone.current && !prefersReducedMotion.current ? 200 : 0 }}
				>
					<EvalBar
						score={evaluation?.score ?? null}
						{orientation}
						direction={phone.current ? 'horizontal' : 'vertical'}
					/>
				</div>
			{/if}
			<Board
				fen={node.fen}
				{line}
				{orientation}
				movable="both"
				{lastMove}
				lastMoveClass={moveClass}
				{shapes}
				{drawMode}
				onmove={playMove}
			/>
			<TypedMove {typing} />
		</div>
		<div class="controls">
			<IconButton
				icon="first"
				label="Start"
				onclick={() => (selected = ROOT)}
				disabled={!node.move}
			/>
			<IconButton
				icon="prev"
				label="Previous move"
				onclick={() => step(-1)}
				disabled={!node.move}
			/>
			<IconButton
				icon="next"
				label="Next move"
				onclick={() => step(1)}
				disabled={!node.children.length}
			/>
			<IconButton
				icon="last"
				label="End of line"
				onclick={() => (selected = lineEnd)}
				disabled={!node.children.length}
			/>
			<IconButton
				icon="flip"
				label="Flip board"
				onclick={() => (orientation = other(orientation))}
			/>
			<IconButton
				icon="pencil"
				label="Draw arrows"
				active={drawMode}
				onclick={() => (drawMode = !drawMode)}
			/>
		</div>
	</section>

	<aside class="panel">
		<section class="engine" aria-label="Engine">
			<div class="engine-head">
				<Toggle label="Engine" bind:checked={engineOn} />
				{#if engineOn}
					<span class="depth tabular">
						{evaluation ? `Depth ${evaluation.depth}` : 'Starting…'}
					</span>
				{/if}
			</div>
			{#if engineOn}
				<Segmented label="Engine lines" options={LINE_OPTIONS} bind:value={lineCount} />
				<ol class="lines">
					{#each evaluation?.lines ?? [] as line, i (i)}
						<li>
							<button type="button" class="line" onclick={() => line.pv[0] && playMove(line.pv[0])}>
								<span class="score tabular" class:black={signedScore(line.score).includes('−')}>
									{signedScore(line.score)}
								</span>
								<span class="pv">{sanLine(node.fen, line.pv)}</span>
							</button>
						</li>
					{/each}
				</ol>
			{/if}
		</section>

		<OpeningName fens={line} />
		<TreeMoves {tree} {selected} {classOf} onselect={(id) => (selected = id)} />

		<div class="node-actions">
			<Button
				size="sm"
				variant="ghost"
				onclick={() => (tree = promote(tree, selected))}
				disabled={!node.move || isMainline(tree, selected)}
			>
				Promote
			</Button>
			<Button size="sm" variant="ghost" icon="trash" onclick={removeSelected} disabled={!node.move}>
				Delete
			</Button>
			<span class="spacer"></span>
			<Button
				size="sm"
				variant="ghost"
				icon="upload"
				onclick={() => ((loadError = ''), (loadOpen = true))}
			>
				Load
			</Button>
			<IconButton icon="download" label="Download PGN" onclick={exportPgn} />
		</div>

		<section class="aids" aria-label="Aids">
			{#each AIDS as aid (aid.key)}
				<Toggle label={aid.label} bind:checked={aids[aid.key]} />
			{/each}
		</section>
	</aside>
</div>

<Sheet bind:open={loadOpen} title="Load a position">
	<form
		class="load"
		onsubmit={(event) => {
			event.preventDefault();
			load(loadText);
		}}
	>
		<textarea
			bind:value={loadText}
			rows="6"
			placeholder="Paste a PGN or FEN"
			aria-label="PGN or FEN"
			spellcheck="false"></textarea>
		{#if loadError}<p class="error" role="alert">{loadError}</p>{/if}
		<div class="load-actions">
			<label class="file">
				<input
					type="file"
					accept=".pgn,.fen,.txt,text/plain"
					onchange={(e) => upload(e.currentTarget.files?.[0])}
				/>
				Upload file
			</label>
			<Button variant="primary" type="submit" disabled={!loadText.trim()}>Load</Button>
		</div>
	</form>
</Sheet>

<style>
	.analysis {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-3);
		padding: calc(var(--space-2) + var(--status-bar)) var(--space-2) var(--space-4);
	}

	.stage {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
	}

	.board-row {
		position: relative;
	}

	.eval {
		padding-bottom: var(--space-2);
	}

	.controls {
		display: flex;
		justify-content: center;
		gap: var(--space-1);
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
		padding: var(--space-3);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
	}

	.engine {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.engine-head {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.engine-head :global(.toggle) {
		flex: 1;
	}

	.depth {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.lines {
		margin: 0;
		padding: 0;
		list-style: none;
		min-height: 1.75rem;
	}

	.line {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
		width: 100%;
		padding: var(--space-1);
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		text-align: left;
		font-size: var(--text-sm);
	}

	@media (hover: hover) {
		.line:hover {
			background: var(--surface-2);
		}
	}

	.score {
		flex: none;
		min-width: 3.25rem;
		padding: 0 var(--space-1);
		border-radius: 4px;
		background: var(--white-side);
		color: var(--black-side);
		font-weight: var(--weight-heavy);
		text-align: center;
	}

	.score.black {
		background: var(--black-side);
		color: var(--white-side);
	}

	.pv {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-muted);
	}

	.panel :global(.tree) {
		min-height: 6rem;
		max-height: 14rem;
		border-top: 1px solid var(--border);
		border-bottom: 1px solid var(--border);
	}

	.node-actions {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}

	.spacer {
		flex: 1;
	}

	.aids {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
		column-gap: var(--space-4);
	}

	.load {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	textarea {
		width: 100%;
		padding: var(--space-2);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		resize: vertical;
	}

	@media (max-width: 759px) {
		/* The board spans the screen, out past the page's padding, square at the screen's edges. */
		.board-row {
			--board-radius: 0;
			margin-inline: calc(-1 * var(--space-2));
		}

		.eval {
			padding-inline: var(--space-2);
		}

		/* iOS zooms into a focused field set under 16px. */
		textarea {
			font-size: var(--text-lg);
		}
	}

	.error {
		color: var(--danger);
		font-size: var(--text-sm);
	}

	.load-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.file {
		color: var(--text-muted);
		font-weight: var(--weight-medium);
		font-size: var(--text-sm);
		cursor: pointer;
	}

	.file input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
	}

	.file:focus-within {
		outline: 2px solid var(--focus);
	}

	@media (min-width: 760px) {
		.analysis {
			grid-template-columns: minmax(0, min(100%, calc(var(--app-height) - 7rem))) min(
					24rem,
					max(20rem, 30vw)
				);
			justify-content: center;
			align-items: start;
			gap: var(--space-5);
			padding: var(--space-5) calc(var(--space-5) + var(--eval-gutter));
		}

		.eval {
			position: absolute;
			inset: 0 calc(100% + var(--space-2)) 0 auto;
			padding: 0;
		}

		.panel {
			position: sticky;
			top: var(--space-5);
			max-height: calc(var(--app-height) - 2 * var(--space-5));
			padding: var(--space-4);
		}

		.panel :global(.tree) {
			flex: 1;
			max-height: none;
		}
	}

	@media (min-width: 760px) and (max-aspect-ratio: 5/6) {
		.analysis {
			grid-template-columns: minmax(0, min(100%, calc(var(--app-height) - 24rem)));
		}

		.panel {
			position: static;
			max-height: none;
		}
	}
</style>
