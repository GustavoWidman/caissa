<script lang="ts">
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { MediaQuery, SvelteMap } from 'svelte/reactivity';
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
	import BoardScreen from '#lib/board/BoardScreen.svelte';
	import { marksToShapes } from '#lib/board/overlays.ts';
	import { loadOpeningBook, type OpeningBook } from '#lib/chess/openings.ts';
	import { findMarks, type OverlayKind } from '#lib/chess/overlays.ts';
	import { fromPgn, lineToPgn, pgnErrorMessage } from '#lib/chess/pgn.ts';
	import { START_FEN, isUci, parseFenText } from '#lib/chess/position.ts';
	import type { Color, Evaluation, Fen, SquareName, Uci } from '#lib/chess/types.ts';
	import { createEngine, type Engine } from '#lib/engine/index.ts';
	import { steadyLines } from '#lib/engine/steady.ts';
	import TypedMove from '#lib/keys/TypedMove.svelte';
	import { MoveTyping, useShortcuts } from '#lib/keys/shortcuts.svelte.ts';
	import { judgeMove, type MoveClass } from '#lib/review/index.ts';
	import type { GameId } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import NavBar from '#lib/ui/NavBar.svelte';
	import Notation from '#lib/ui/Notation.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { duration, easeIn, easeOut } from '#lib/ui/motion.ts';
	import MoveList from '#lib/ui/MoveList.svelte';
	import OpeningName from '#lib/ui/OpeningName.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import Toolbar, { type Tool } from '#lib/ui/Toolbar.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';
	import { getStore } from '../store.ts';

	interface Props {
		/** The screen this board was opened over, which Back returns to; none for the tab's own. */
		parent?: string;
	}

	let { parent }: Props = $props();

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

	const desktop = new MediaQuery('(min-width: 760px)');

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
	let aidsOpen = $state(false);
	let menuOpen = $state(false);
	let treeOpen = $state(false);
	let loadOpen = $state(false);
	let loadText = $state('');
	let loadError = $state('');
	let book = $state.raw<OpeningBook | null>(null);

	const evals = new SvelteMap<Fen, Evaluation>();
	let live = $state.raw<Evaluation | null>(null);
	let engine: Promise<Engine> | undefined;
	/** The engine failed to start. It starts afresh on the next position, or turned off and on. */
	let engineFailed = $state(false);

	const node = $derived(nodeOf(tree, selected));
	const line = $derived(pathTo(tree, selected).map((n) => n.fen));
	const evaluation = $derived(live?.fen === node.fen ? live : (evals.get(node.fen) ?? null));
	/**
	 * The lines as shown, which keep their order while the engine flips between near-equal moves.
	 * The eval bar reads the top one, so the two always agree.
	 */
	let lastShown: Evaluation | null = null;
	const shown = $derived.by(() => {
		lastShown = evaluation && steadyLines(lastShown, evaluation);
		return lastShown;
	});
	/** How the game stands when the position on the board ends it, which leaves no line to show. */
	const ended = $derived.by(() => {
		if (!evaluation || evaluation.lines.length) return null;
		const { score } = evaluation;
		if (score.kind !== 'mate') return 'Stalemate';
		return `Checkmate. ${score.winner === 'white' ? 'White' : 'Black'} wins.`;
	});
	const engineState = $derived.by(() => {
		if (ended) return ended;
		if (engineFailed) return 'Engine didn’t start';
		return evaluation ? `Depth ${evaluation.depth}` : 'Starting…';
	});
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
			if (!engine) {
				engineFailed = false;
				engine = createEngine();
			}
			const ready = await engine.catch(() => null);
			if (!ready) {
				engine = undefined;
				engineFailed = true;
			}
			if (!ready || controller.signal.aborted) return;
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
		for (const known of analysis?.evals ?? []) if (known) record(known);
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
	/** The line through the move on the board to its end, for a phone's strip of moves. */
	const stripLine = $derived(pathTo(tree, lineEnd));
	const stripPly = $derived(stripLine.findIndex((n) => n.id === selected));
	const stripMoves = $derived(
		stripLine.slice(1).map((n) => ({ san: n.move!.san, class: classOf(n) }))
	);
	const rootFields = $derived(rootOf(tree).fen.split(' '));
	/** Whether any move has been played, so the opening has a line to name. */
	const played = $derived(rootOf(tree).children.length > 0);

	function removeSelected() {
		if (!node.move) return;
		const parent = node.move.parent;
		setTree(deleteNode(tree, selected), parent);
	}

	function openLoad() {
		menuOpen = false;
		loadError = '';
		loadOpen = true;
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
		const best = engineOn ? shown?.lines[0]?.pv[0] : undefined;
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

	const flip = () => (orientation = other(orientation));

	const typing = new MoveTyping(() => node.fen, playMove);
	useShortcuts({
		screen: () => 'analysis',
		typing,
		actions: {
			back: { run: () => step(-1) },
			forward: { run: () => step(1) },
			start: { run: () => (selected = ROOT) },
			end: { run: () => (selected = lineEnd) },
			flip: { run: flip }
		}
	});

	const tools = $derived<Tool[]>([
		{ icon: 'bolt', label: 'Engine', onclick: () => (engineOn = !engineOn), on: engineOn },
		{ icon: 'flip', label: 'Flip', onclick: flip },
		{ icon: 'pencil', label: 'Draw', onclick: () => (drawMode = !drawMode), on: drawMode },
		{ icon: 'eye', label: 'Aids', onclick: () => (aidsOpen = true) },
		{ icon: 'more', label: 'More', onclick: () => (menuOpen = true) }
	]);
	const deskTools: Tool[] = [{ icon: 'eye', label: 'Aids', onclick: () => (aidsOpen = true) }];

	/**
	 * On a phone the tab's own board has the tab bar where a toolbar would be, so the switch for
	 * the engine and More stand in its nav bar; a board pushed over a tab has the toolbar.
	 */
	const tabbed = $derived(!parent && !desktop.current);

	/** Runs one of More's choices, closing it first. */
	const fromMenu = (run: () => void) => () => {
		menuOpen = false;
		run();
	};
</script>

<svelte:head><title>Analysis · caissa</title></svelte:head>

{#snippet steps()}
	{@const size = desktop.current ? 'md' : 'lg'}
	<IconButton
		icon="first"
		label="Start"
		{size}
		onclick={() => (selected = ROOT)}
		disabled={!node.move}
	/>
	<IconButton
		icon="prev"
		label="Previous move"
		{size}
		onclick={() => step(-1)}
		disabled={!node.move}
		data-repeat
	/>
	<IconButton
		icon="next"
		label="Next move"
		{size}
		onclick={() => step(1)}
		disabled={!node.children.length}
		data-repeat
	/>
	<IconButton
		icon="last"
		label="End of line"
		{size}
		onclick={() => (selected = lineEnd)}
		disabled={!node.children.length}
	/>
{/snippet}

{#snippet depth()}
	<span class="depth tabular">
		{#if engineOn}{engineState}{/if}
	</span>
{/snippet}

<!-- Each line keeps to one row, and shows only the moves that fit it whole. -->
{#snippet engineLines()}
	<ol class="lines" aria-label="Engine lines">
		<!-- Each line fades in as it comes and out as it goes, the engine turned off included. -->
		{#each engineOn ? (shown?.lines ?? []) : [] as pv, i (i)}
			<li
				in:fade={{ duration: duration('base'), easing: easeOut }}
				out:fade={{ duration: duration('fast'), easing: easeIn }}
			>
				<button type="button" class="line" onclick={() => pv.pv[0] && playMove(pv.pv[0])}>
					<span class="score tabular" class:black={signedScore(pv.score).includes('−')}>
						{signedScore(pv.score)}
					</span>
					<!-- A move without its number is Black's: White's moves all carry theirs. -->
					<span class="pv">
						{#each sanLine(node.fen, pv.pv) as move, j (j)}<span>
								<Notation text={move} color="black" />
							</span>{/each}
					</span>
				</button>
			</li>
		{/each}
	</ol>
{/snippet}

{#snippet moveTree()}
	<div class="moves">
		<TreeMoves {tree} {selected} {classOf} onselect={(id) => (selected = id)} />
	</div>
{/snippet}

{#snippet nodeActions()}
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
	</div>
{/snippet}

<!-- On a phone the engine speaks over the board: its lines, or that it is off. -->
{#snippet engineSpeech()}
	<div class="engine" style:--count={lineCount}>
		{#if engineOn}
			{@render engineLines()}
		{:else}
			<p class="off" in:fade={{ duration: duration('base'), easing: easeOut }}>Engine off</p>
		{/if}
	</div>
{/snippet}

<!-- On a phone, over the board: the evaluation bar. -->
{#snippet phoneTop()}{@render evalRow()}{/snippet}

<!-- On a phone, under the board: the opening the line has reached, and the engine's depth. -->
{#snippet phoneOpening()}
	<div class="opening-row">
		{#if played}<OpeningName fens={line} />{:else}<span class="start">Starting position</span>{/if}
		{@render depth()}
	</div>
{/snippet}

<!-- On a phone the line's moves, the one on the board in the middle, stepped with the arrows. -->
{#snippet phoneStrip()}
	<IconButton
		icon="prev"
		label="Previous move"
		size="lg"
		onclick={() => step(-1)}
		disabled={!node.move}
		data-repeat
	/>
	<MoveList
		moves={stripMoves}
		ply={stripPly}
		onjump={(p) => (selected = stripLine[p]!.id)}
		firstColor={rootFields[1] === 'b' ? 'black' : 'white'}
		firstMoveNumber={Number(rootFields[5])}
	/>
	<IconButton
		icon="next"
		label="Next move"
		size="lg"
		onclick={() => step(1)}
		disabled={!node.children.length}
		data-repeat
	/>
{/snippet}

<!-- On a phone the row stays while the engine is off, so the board keeps its place. -->
{#snippet evalRow()}
	{#if engineOn}
		<EvalBar
			score={shown?.lines[0]?.score ?? evaluation?.score ?? null}
			{orientation}
			direction={desktop.current ? 'vertical' : 'horizontal'}
		/>
	{:else if !desktop.current}
		<div class="track">Engine off</div>
	{/if}
{/snippet}

{#if parent || !desktop.current}
	<NavBar title="Analysis" {parent}>
		{#snippet actions()}
			{#if tabbed}
				<IconButton
					icon="bolt"
					label={engineOn ? 'Turn the engine off' : 'Turn the engine on'}
					size="lg"
					active={engineOn}
					onclick={() => (engineOn = !engineOn)}
				/>
				<IconButton icon="more" label="More" size="lg" onclick={() => (menuOpen = true)} />
			{/if}
		{/snippet}
	</NavBar>
{/if}

<!--
	On a phone the engine's lines stand over the board and its evaluation bar right over it; under
	it come the opening, the line's moves and the tools. The whole tree of moves is in a sheet.
-->
<BoardScreen
	screen="analysis"
	evaluation={desktop.current ? evalRow : undefined}
	opponent={desktop.current ? deskOpening : phoneTop}
	own={desktop.current ? deskSteps : phoneOpening}
	speech={engineSpeech}
	strip={phoneStrip}
	controls={tabbed ? undefined : toolbar}
>
	{#snippet board()}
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
	{/snippet}

	{#snippet message()}
		<div class="engine-head" role="group" aria-label="Engine controls">
			<Toggle label="Engine" bind:checked={engineOn} />
			{@render depth()}
		</div>
		{@render engineLines()}
	{/snippet}

	{#snippet head()}
		<h1>Analysis</h1>
		<div class="head-actions">
			<Button size="sm" variant="ghost" icon="upload" onclick={openLoad}>Load</Button>
			<IconButton icon="download" label="Download PGN" onclick={exportPgn} />
		</div>
	{/snippet}

	{#snippet panel()}
		{@render moveTree()}
		{@render nodeActions()}
	{/snippet}
</BoardScreen>

{#snippet toolbar()}
	<Toolbar
		label="Analysis controls"
		tools={desktop.current ? deskTools : tools}
		variant={desktop.current ? 'tile' : 'bar'}
	/>
{/snippet}

<!-- On a wider screen the bar over the board names the opening, the bar under it steps. -->
{#snippet deskOpening()}
	{#if played}<OpeningName fens={line} />{/if}
{/snippet}

{#snippet deskSteps()}
	<div class="steps">
		{@render steps()}
		<span class="spacer"></span>
		<IconButton icon="flip" label="Flip board" onclick={flip} />
		<IconButton
			icon="pencil"
			label="Draw arrows"
			active={drawMode}
			onclick={() => (drawMode = !drawMode)}
		/>
	</div>
{/snippet}

<!-- On a phone the whole tree of moves, with its variations, is a sheet away. -->
{#if !desktop.current}
	<Sheet bind:open={treeOpen} title="Moves">
		<div class="tree-sheet">
			{@render moveTree()}
			{@render nodeActions()}
		</div>
	</Sheet>
{/if}

<Sheet bind:open={aidsOpen} title="Aids">
	<div class="line-count">
		<span>Engine lines</span>
		<Segmented label="Engine lines" options={LINE_OPTIONS} bind:value={lineCount} />
	</div>
	{#each AIDS as aid (aid.key)}
		<Toggle label={aid.label} bind:checked={aids[aid.key]} />
	{/each}
</Sheet>

<!-- Under the tab bar the toolbar's choices are here too. -->
<Sheet bind:open={menuOpen} title="Analysis">
	<div class="menu">
		{#if tabbed}
			<Button size="lg" icon="flip" onclick={fromMenu(flip)}>Flip board</Button>
			<Button size="lg" icon="pencil" onclick={fromMenu(() => (drawMode = !drawMode))}>
				{drawMode ? 'Stop drawing' : 'Draw arrows'}
			</Button>
			<Button size="lg" icon="eye" onclick={fromMenu(() => (aidsOpen = true))}>Aids</Button>
		{/if}
		<Button size="lg" icon="games" onclick={fromMenu(() => (treeOpen = true))}>Moves</Button>
		<Button size="lg" icon="upload" onclick={openLoad}>Load</Button>
		<Button size="lg" icon="download" onclick={fromMenu(exportPgn)}>Download PGN</Button>
		<Button
			size="lg"
			onclick={fromMenu(() => (tree = promote(tree, selected)))}
			disabled={!node.move || isMainline(tree, selected)}
		>
			Promote
		</Button>
		<Button size="lg" icon="trash" onclick={fromMenu(removeSelected)} disabled={!node.move}>
			Delete
		</Button>
	</div>
</Sheet>

<Sheet bind:open={loadOpen} title="Load a position">
	<form
		class="load"
		onsubmit={(event) => {
			event.preventDefault();
			load(loadText);
		}}
	>
		<!-- The field in an inset card that rings as a whole, over its two ways in, side by side. -->
		<div class="group" class:invalid={!!loadError}>
			<TextField
				class="paste"
				bind:value={loadText}
				rows={5}
				mono
				placeholder="Paste a PGN or FEN"
				aria-label="PGN or FEN"
				spellcheck="false"
				autocapitalize="off"
				autocomplete="off"
				oninput={() => (loadError = '')}
			/>
		</div>
		{#if loadError}<p class="error" role="alert">{loadError}</p>{/if}
		<div class="load-actions">
			<label class="file">
				<input
					type="file"
					accept=".pgn,.fen,.txt,text/plain"
					onchange={(e) => upload(e.currentTarget.files?.[0])}
				/>
				<Icon name="upload" size={20} />
				Upload file
			</label>
			<Button variant="primary" size="lg" type="submit" disabled={!loadText.trim()}>Load</Button>
		</div>
	</form>
</Sheet>

<style>
	/* An evaluation bar's track, empty, holding its row while the engine is off. */
	.track {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 18px;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		outline: 1px solid var(--border);
		outline-offset: -1px;
		color: var(--text-faint);
		font-size: var(--text-xs);
	}

	.steps {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: space-evenly;
		gap: var(--space-1);
	}

	.spacer {
		flex: 1;
	}

	h1 {
		font-size: var(--text-lg);
	}

	.head-actions {
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}

	/*
	 * Over a phone's board, the engine's lines at the foot of the area, nearest the board. Lines
	 * the area has no room for scroll inside it.
	 */
	.engine {
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		height: 100%;
		padding-bottom: var(--space-1);
	}

	.engine .lines {
		--row: 1.75rem;
		flex: 0 1 auto;
		max-height: calc(var(--count) * var(--row));
		min-height: var(--row);
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.off {
		align-self: center;
		margin-block: auto;
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	/* The opening the line has reached, in the slim row under a phone's board. */
	.opening-row {
		display: flex;
		align-items: center;
		min-width: 0;
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.opening-row :global(.opening),
	.start {
		flex: 1;
		min-width: 0;
	}

	.start {
		color: var(--text-faint);
	}

	.tree-sheet {
		display: flex;
		flex-direction: column;
		height: min(24rem, 60dvh);
		padding-bottom: var(--space-3);
	}

	/* The engine's toolbar over its lines: a raised strip holding the switch. */
	.engine-head {
		--row: 2.75rem;
		flex: none;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		height: var(--row);
		margin-bottom: var(--space-2);
		padding: 0 var(--space-3);
		border-radius: var(--radius-md);
		background: var(--raised);
		box-shadow: var(--raised-shadow);
	}

	.engine-head :global(.toggle) {
		flex: 1;
		min-height: 0;
		padding: 0;
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
	}

	/* The depth reached, a figure in a chip at the end of its row. */
	.depth {
		flex: none;
		color: var(--text-muted);
		font-size: var(--text-xs);
		font-weight: var(--weight-bold);
	}

	.depth:not(:empty) {
		padding: var(--space-half) var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--sunken);
	}

	/* A line's row, the same height whether it holds a line or waits for one. */
	.lines {
		--row: 1.75rem;
		flex: none;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.engine-head + .lines {
		height: calc(3 * var(--row));
	}

	.lines li {
		height: var(--row);
	}

	.line {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		height: 100%;
		padding: 0 var(--space-1);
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

	/* A line's score: a raised chip in the colour of the side it favours, at the line's start. */
	.score {
		flex: none;
		min-width: 3.25rem;
		padding: 0 var(--space-1);
		border-radius: var(--radius-sm);
		background: var(--raised-white);
		box-shadow: var(--raised-white-shadow);
		color: var(--black-side);
		font-family: var(--font-display);
		font-weight: var(--weight-heavy);
		line-height: 1.375rem;
		text-align: center;
	}

	.score.black {
		background: var(--raised-black);
		box-shadow: var(--raised-black-shadow);
		color: var(--white-side);
	}

	/* The moves that do not fit the row whole wrap onto a second one, out of sight. */
	.pv {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		column-gap: 0.3em;
		height: 1lh;
		min-width: 0;
		overflow: hidden;
		color: var(--text-muted);
	}

	.pv > span {
		white-space: nowrap;
	}

	.moves {
		flex: 1 1 0;
		display: flex;
		flex-direction: column;
		min-height: 3rem;
	}

	.moves :global(.tree) {
		flex: 1;
		min-height: 0;
	}

	.node-actions {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-2);
		border-top: 1px solid var(--border);
	}

	.line-count {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		min-height: 3rem;
	}

	.line-count :global(.segmented) {
		flex: none;
		width: 15rem;
	}

	.menu {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
		padding-bottom: var(--space-3);
	}

	.load {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-1) 0 var(--space-3);
	}

	/* The field and the file row in one inset card, which rings as a whole while it has focus. */
	.group {
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-lg);
		background: var(--surface-2);
		box-shadow: var(--hairline);
		overflow: hidden;
		transition: var(--transition-control);
	}

	.group:focus-within {
		box-shadow:
			var(--hairline),
			0 0 0 2px var(--focus);
	}

	.group.invalid {
		box-shadow:
			var(--hairline),
			0 0 0 2px var(--danger);
	}

	.group :global(.paste) {
		max-width: none;
		padding: var(--space-3);
		border: 0;
		border-radius: 0;
		background: none;
		box-shadow: none;
		resize: none;
	}

	.group :global(.paste:focus-visible) {
		outline: none;
	}

	.load-actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}

	/* The file picker's label, drawn as a raised secondary button beside Load. */
	.file {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		height: 3rem;
		border-radius: var(--radius-lg);
		background: var(--raised);
		box-shadow: var(--raised-shadow);
		color: var(--text);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		cursor: pointer;
		transition: var(--transition-control);
	}

	.file:active {
		background: var(--raised-pressed);
		box-shadow: var(--raised-shadow-pressed);
		transition-duration: var(--dur-instant);
	}

	@media (hover: hover) {
		.file:hover {
			background: var(--raised-hover);
		}
	}

	.file input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
	}

	.file:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	.error {
		margin-top: calc(-1 * var(--space-1));
		color: var(--danger-text);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}
</style>
