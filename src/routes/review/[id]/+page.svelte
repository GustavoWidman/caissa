<script lang="ts">
	import { onMount } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery } from 'svelte/reactivity';
	import type { DrawShape } from '@lichess-org/chessground/draw';
	import type { Key } from '@lichess-org/chessground/types';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import EvalGraph, { GRAPH_CLASSES } from '#lib/analysis/EvalGraph.svelte';
	import ReviewSummary from '#lib/analysis/ReviewSummary.svelte';
	import { downloadPgn } from '#lib/analysis/files.ts';
	import { moveLabel, other, signedScore } from '#lib/analysis/format.ts';
	import { RETRY_CLASSES, judgeRetry, verdictOf, type RetryVerdict } from '#lib/analysis/retry.ts';
	import { REVIEW_DEPTH } from '#lib/analysis/runner.ts';
	import { ReviewSession, studentOf } from '#lib/analysis/session.svelte.ts';
	import Board from '#lib/board/Board.svelte';
	import { coachShapes } from '#lib/board/overlays.ts';
	import { loadOpeningBook } from '#lib/chess/openings.ts';
	import { toPgn } from '#lib/chess/pgn.ts';
	import { play, replay, sanOf, turnOf } from '#lib/chess/position.ts';
	import type { Color, Fen, SquareName, Uci } from '#lib/chess/types.ts';
	import type { CoachNote } from '#lib/coach/index.ts';
	import { createAnalyser, createEngine, type Analyser } from '#lib/engine/index.ts';
	import { playerFace } from '#lib/faces/own.ts';
	import { useShortcuts } from '#lib/keys/shortcuts.svelte.ts';
	import { expectedPoints, type MoveClass, type MoveJudgement } from '#lib/review/index.ts';
	import type { GameId, Player } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import CoachBubble from '#lib/ui/CoachBubble.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import MoveList from '#lib/ui/MoveList.svelte';
	import NavBar from '#lib/ui/NavBar.svelte';
	import OpeningName from '#lib/ui/OpeningName.svelte';
	import PlayerBar from '#lib/ui/PlayerBar.svelte';
	import { MOVE_CLASSES, annotationShape } from '#lib/ui/classes.ts';
	import { getStore } from '../../store.ts';

	type Retry =
		| { readonly kind: 'off' }
		| { readonly kind: 'trying'; readonly ply: number }
		| { readonly kind: 'checking'; readonly ply: number; readonly uci: Uci }
		| {
				readonly kind: 'judged';
				readonly ply: number;
				readonly uci: Uci;
				readonly judgement: MoveJudgement;
				readonly verdict: RetryVerdict;
		  }
		| { readonly kind: 'shown'; readonly ply: number };

	const ON_TARGET: ReadonlySet<MoveClass> = new Set([
		'brilliant',
		'great',
		'best',
		'book',
		'forced'
	]);

	const phone = new MediaQuery('(max-width: 759px)');
	const session = new ReviewSession();
	let mode = $state<'summary' | 'moves'>('summary');
	let ply = $state(0);
	let orientation = $state<Color>('white');
	let retry = $state.raw<Retry>({ kind: 'off' });
	let copied = $state(false);
	let analyser: Promise<Analyser> | undefined;

	const game = $derived(session.game);
	const review = $derived(session.review);
	const phase = $derived(session.phase);
	const fens = $derived(game ? replay(game.startFen, game.moves) : []);
	const student = $derived(game ? studentOf(game) : 'white');
	const current = $derived(ply > 0 ? review?.plies[ply - 1] : undefined);
	const progress = $derived(
		phase.kind === 'analysing' ? Math.round((100 * phase.done) / phase.total) : 100
	);

	onMount(() => {
		void (async () => {
			await session.load(await getStore(), page.params.id as GameId);
			if (!session.game) return;
			orientation = studentOf(session.game);
			ply = session.game.moves.length;
		})();
		return () => {
			session.dispose();
			void analyser?.then((a) => a.dispose());
		};
	});

	const ratingOf = (player: Player) => (player.kind === 'bot' ? player.rating : null);
	const players = $derived(
		game
			? {
					white: {
						name: game.white.name,
						face: playerFace(game.white, settings.current.face)
					},
					black: {
						name: game.black.name,
						face: playerFace(game.black, settings.current.face)
					}
				}
			: null
	);

	const squares = (uci: Uci) => [uci.slice(0, 2), uci.slice(2, 4)] as [SquareName, SquareName];
	const arrow = (uci: Uci, brush: string): DrawShape => ({
		orig: uci.slice(0, 2) as Key,
		dest: uci.slice(2, 4) as Key,
		brush
	});
	const bestOf = (at: number) => review?.plies[at - 1]?.judgement.best?.pv[0];

	const view = $derived.by(() => {
		if (retry.kind !== 'off') {
			const before = fens[retry.ply - 1]!;
			const best = bestOf(retry.ply);
			if (retry.kind === 'trying')
				return { fen: before, lastMove: null, moveClass: null, shapes: [] };
			if (retry.kind === 'shown' && best)
				return {
					fen: play(before, best),
					lastMove: squares(best),
					moveClass: null,
					shapes: [arrow(best, 'best')]
				};
			const uci = retry.kind === 'shown' ? game!.moves[retry.ply - 1]! : retry.uci;
			const moveClass = retry.kind === 'judged' ? retry.judgement.class : null;
			const shapes = moveClass ? [annotationShape(squares(uci)[1], moveClass, orientation)] : [];
			return { fen: play(before, uci), lastMove: squares(uci), moveClass, shapes };
		}
		const fen = fens[ply] ?? fens[0]!;
		if (!current) return { fen, lastMove: null, moveClass: null, shapes: [] };
		const moveClass = current.judgement.class;
		const shapes: DrawShape[] = [annotationShape(squares(current.uci)[1], moveClass, orientation)];
		const best = current.judgement.best?.pv[0];
		if (best && best !== current.uci && !ON_TARGET.has(current.judgement.class))
			shapes.push(arrow(best, 'best'));
		for (const shape of coachShapes(current.note.shapes))
			if (!shapes.some((s) => s.orig === shape.orig && s.dest === shape.dest)) shapes.push(shape);
		return { fen, lastMove: squares(current.uci), moveClass, shapes };
	});

	/** The positions from the start to the one on the board. */
	const line = $derived.by(() => {
		if (retry.kind === 'off') return fens.slice(0, ply + 1);
		const before = fens.slice(0, retry.ply);
		return retry.kind === 'trying' ? before : [...before, view.fen];
	});

	const score = $derived(session.evals[retry.kind === 'off' ? ply : retry.ply - 1]?.score ?? null);

	const startNote = $derived<CoachNote>({
		tone: 'neutral',
		headline: review?.opening?.name ?? 'Starting position',
		body: '',
		shapes: []
	});

	const note = $derived.by((): { note: CoachNote; moveClass: MoveClass | null } => {
		const bestSan = (at: number) => {
			const best = bestOf(at);
			return best ? sanOf(fens[at - 1]!, best) : '';
		};
		switch (retry.kind) {
			case 'trying':
				return {
					note: { tone: 'neutral', headline: 'Find a better move.', body: '', shapes: [] },
					moveClass: null
				};
			case 'checking':
				return {
					note: { tone: 'neutral', headline: 'Checking…', body: '', shapes: [] },
					moveClass: null
				};
			case 'shown':
				return {
					note: {
						tone: 'neutral',
						headline: `${bestSan(retry.ply)} was best.`,
						body: review?.plies[retry.ply - 1]?.note.body ?? '',
						shapes: []
					},
					moveClass: 'best'
				};
			case 'judged': {
				const headline = {
					best: 'You found the best move.',
					good: `Good move. ${bestSan(retry.ply)} was best.`,
					miss: `${MOVE_CLASSES[retry.judgement.class].label}. Try again.`
				}[retry.verdict];
				const tone = retry.verdict === 'miss' ? 'warning' : 'praise';
				return { note: { tone, headline, body: '', shapes: [] }, moveClass: retry.judgement.class };
			}
			case 'off':
				return current
					? { note: current.note, moveClass: current.judgement.class }
					: { note: startNote, moveClass: null };
		}
	});

	const moveItems = $derived(
		game?.moves.map((uci, i) => ({
			san: review?.plies[i]?.san ?? sanOf(fens[i]!, uci),
			class: review?.plies[i]?.judgement.class ?? null
		})) ?? []
	);

	const moments = $derived(
		review
			? [
					...new Set([
						...review.plies
							.filter((p) => p.color === student && RETRY_CLASSES.has(p.judgement.class))
							.map((p) => p.ply + 1),
						...review.keyMoments.map((p) => p + 1)
					])
				].sort((a, b) => a - b)
			: []
	);
	const nextMoment = $derived(moments.find((m) => m > ply));

	const canRetry = $derived(
		retry.kind === 'off' &&
			current !== undefined &&
			current.color === student &&
			RETRY_CLASSES.has(current.judgement.class)
	);

	const points = $derived(session.evals.map((e) => expectedPoints(e.score)));
	const graphMarks = $derived(
		review?.plies
			.filter((p) => GRAPH_CLASSES.has(p.judgement.class))
			.map((p) => ({ index: p.ply + 1, class: p.judgement.class })) ?? []
	);

	function describe(index: number): string {
		const evaluation = session.evals[index];
		const scoreText = evaluation ? signedScore(evaluation.score) : '';
		if (index === 0 || !game) return `Start  ${scoreText}`;
		return `${moveLabel(fens[index - 1]!)} ${moveItems[index - 1]?.san ?? ''}  ${scoreText}`;
	}

	function go(target: number) {
		retry = { kind: 'off' };
		ply = Math.max(0, Math.min(fens.length - 1, target));
	}

	function start() {
		mode = 'moves';
		go(1);
		window.scrollTo({ top: 0 });
	}

	function setRetry(kind: 'trying' | 'shown') {
		retry = { kind, ply: retry.kind === 'off' ? ply : retry.ply };
		window.scrollTo({ top: 0, behavior: prefersReducedMotion.current ? 'instant' : 'smooth' });
	}

	function nextMistake() {
		go(nextMoment ?? fens.length - 1);
	}

	function evaluate(fen: Fen) {
		analyser ??= createEngine().then(createAnalyser);
		return analyser.then((a) => a.evaluate(fen, { depth: REVIEW_DEPTH }));
	}

	async function tryMove(uci: Uci) {
		if (retry.kind !== 'trying' || !game) return;
		const at = retry.ply;
		retry = { kind: 'checking', ply: at, uci };
		const judgement = await judgeRetry({
			fenBefore: fens[at - 1]!,
			uci,
			before: session.evals[at - 1]!,
			previous: game.moves[at - 2],
			book: await loadOpeningBook(),
			evaluate
		});
		if (retry.kind === 'checking' && retry.uci === uci)
			retry = { kind: 'judged', ply: at, uci, judgement, verdict: verdictOf(judgement) };
	}

	async function copyPgn() {
		if (!game) return;
		await navigator.clipboard.writeText(toPgn(game));
		copied = true;
		setTimeout(() => (copied = false), 1600);
	}

	const stepping = () => mode === 'moves';
	useShortcuts({
		screen: () => 'review',
		actions: {
			back: { run: () => go(ply - 1), when: stepping },
			forward: { run: () => go(ply + 1), when: stepping },
			start: { run: () => go(0), when: stepping },
			end: { run: () => go(fens.length - 1), when: stepping },
			flip: { run: () => (orientation = other(orientation)) },
			nextMoment: { run: nextMistake, when: () => stepping() && nextMoment !== undefined }
		}
	});

	const top = $derived(other(orientation));
</script>

<svelte:head><title>Game review · caissa</title></svelte:head>

<NavBar title="Game review" parent={resolve('/games')}>
	{#snippet actions()}
		{#if mode === 'moves'}
			<Button size="sm" variant="ghost" onclick={() => (mode = 'summary')}>Summary</Button>
		{/if}
	{/snippet}
</NavBar>

{#if phase.kind === 'missing'}
	<p class="message">
		This game is not on this device.
		<Button size="sm" variant="ghost" href={resolve('/games')}>Your games</Button>
	</p>
{:else if game && players}
	<div class="review" class:summary-mode={mode === 'summary'}>
		{#if !(phone.current && mode === 'summary')}
			<section class="stage" aria-label="Board">
				<PlayerBar
					name={players[top].name}
					face={players[top].face}
					rating={ratingOf(game[top])}
					color={top}
					fen={view.fen}
				/>
				<div class="board-row">
					<div class="eval">
						<EvalBar {score} {orientation} direction={phone.current ? 'horizontal' : 'vertical'} />
					</div>
					<Board
						fen={view.fen}
						{line}
						{orientation}
						movable={retry.kind === 'trying' ? student : null}
						lastMove={view.lastMove}
						lastMoveClass={view.moveClass}
						shapes={view.shapes}
						onmove={tryMove}
					/>
				</div>
				<PlayerBar
					name={players[orientation].name}
					face={players[orientation].face}
					rating={ratingOf(game[orientation])}
					color={orientation}
					fen={view.fen}
				/>
			</section>
		{/if}

		<aside class="panel">
			<header>
				<h1>Game review</h1>
				{#if phase.kind === 'analysing'}
					<span class="status tabular" role="status">Analysing {progress}%</span>
				{:else if phase.kind === 'failed'}
					<span class="status failed" role="status">Analysis failed</span>
				{:else if mode === 'moves'}
					<Button size="sm" variant="ghost" onclick={() => (mode = 'summary')}>Summary</Button>
				{/if}
			</header>
			{#if phase.kind === 'analysing'}
				<div class="progress" aria-hidden="true">
					<span style:scale="{progress / 100} 1"></span>
				</div>
			{/if}

			{#snippet graph()}
				<EvalGraph
					{points}
					total={fens.length}
					marks={graphMarks}
					current={mode === 'summary' ? fens.length - 1 : ply}
					{describe}
					onjump={(index) => {
						mode = 'moves';
						go(index);
					}}
				/>
			{/snippet}

			{#if mode === 'summary'}
				<div class="summary-body">
					<ReviewSummary {review} settled={phase.kind === 'ready'} {players} {graph} />
				</div>
				<div class="footer">
					<Button variant="primary" size="lg" block onclick={start} disabled={!review}>
						Start review
					</Button>
				</div>
			{:else}
				<div class="coach">
					<CoachBubble
						tone={note.note.tone}
						headline={note.note.headline}
						body={note.note.body}
						moveClass={note.moveClass}
					>
						{#snippet actions()}
							{#if canRetry}
								<Button size="sm" variant="primary" onclick={() => setRetry('trying')}>
									Retry
								</Button>
							{:else if retry.kind === 'judged' || retry.kind === 'shown'}
								{#if retry.kind === 'shown' || retry.verdict === 'miss'}
									<Button size="sm" onclick={() => setRetry('trying')}>Try again</Button>
								{/if}
								{#if retry.kind === 'judged' && retry.verdict !== 'best'}
									<Button size="sm" onclick={() => setRetry('shown')}>Show</Button>
								{/if}
								<Button size="sm" variant="primary" onclick={nextMistake}>Next</Button>
							{:else if retry.kind === 'trying'}
								<Button size="sm" variant="ghost" onclick={() => go(ply)}>Cancel</Button>
							{/if}
						{/snippet}
					</CoachBubble>
				</div>

				<div class="controls">
					<IconButton icon="first" label="First move" onclick={() => go(0)} disabled={ply === 0} />
					<IconButton
						icon="prev"
						label="Previous move"
						onclick={() => go(ply - 1)}
						disabled={ply === 0}
					/>
					<IconButton
						icon="next"
						label="Next move"
						onclick={() => go(ply + 1)}
						disabled={ply === fens.length - 1}
					/>
					<IconButton
						icon="last"
						label="Last move"
						onclick={() => go(fens.length - 1)}
						disabled={ply === fens.length - 1}
					/>
					<Button size="sm" onclick={nextMistake} disabled={nextMoment === undefined}>
						Next mistake
					</Button>
				</div>

				<div class="graph-slot">{@render graph()}</div>

				<OpeningName fens={fens.slice(0, ply + 1)} />
				<MoveList
					moves={moveItems}
					{ply}
					onjump={go}
					firstColor={turnOf(game.startFen)}
					firstMoveNumber={Number(game.startFen.split(' ')[5])}
				/>

				<div class="tools">
					<IconButton
						icon="flip"
						label="Flip board"
						onclick={() => (orientation = other(orientation))}
					/>
					<Button
						size="sm"
						variant="ghost"
						icon="analysis"
						href={`${resolve('/analysis')}?game=${game.id}&ply=${ply}`}
					>
						Analyse
					</Button>
					<Button size="sm" variant="ghost" icon="share" onclick={copyPgn}>
						{copied ? 'Copied' : 'Copy PGN'}
					</Button>
					<IconButton icon="download" label="Download PGN" onclick={() => downloadPgn(game!)} />
				</div>
			{/if}
		</aside>
	</div>
{/if}

<style>
	.message {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-5);
		color: var(--text-faint);
	}

	.review {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-3);
		padding: calc(var(--space-2) + var(--status-bar)) var(--space-2) var(--space-4);
	}

	.stage {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		min-width: 0;
	}

	.board-row {
		position: relative;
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

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 2.125rem;
		gap: var(--space-2);
	}

	.status {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.failed {
		color: var(--danger);
	}

	.progress {
		height: 4px;
		border-radius: var(--radius-full);
		background: var(--surface-3);
		overflow: hidden;
	}

	.progress span {
		display: block;
		height: 100%;
		background: var(--primary);
		transform-origin: left;
		transition: scale var(--dur-data) var(--ease-out);
	}

	.controls {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
	}

	.controls :global(.button) {
		margin-left: var(--space-2);
	}

	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1);
	}

	@media (max-width: 759px) {
		.message,
		.review {
			padding-top: calc(var(--space-2) + var(--status-bar) + var(--navbar-height));
		}

		header h1 {
			display: none;
		}

		.summary-mode header:not(:has(.status)) {
			display: none;
		}

		.footer {
			position: sticky;
			bottom: 0;
			padding: var(--space-2) 0 calc(var(--space-2) + var(--safe-bottom));
			background: var(--surface);
		}

		.review:not(.summary-mode) .panel {
			padding: 0;
			background: none;
			border: 0;
		}

		.review:not(.summary-mode) header {
			display: none;
		}

		/* The board spans the screen, out past the page's padding, square at the screen's edges. */
		.board-row {
			--board-radius: 0;
			margin-inline: calc(-1 * var(--space-2));
		}

		.eval {
			padding: 0 var(--space-2) var(--space-2);
		}

		.coach {
			order: -2;
		}

		.controls {
			order: -1;
		}
	}

	@media (min-width: 760px) {
		.review {
			grid-template-columns: minmax(0, min(100%, calc(var(--app-height) - 8.5rem))) min(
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
		}

		.panel {
			position: sticky;
			top: var(--space-5);
			max-height: calc(var(--app-height) - 2 * var(--space-5));
			padding: var(--space-4);
			overflow: hidden;
		}

		.summary-body {
			min-height: 0;
			overflow-y: auto;
		}

		.panel :global(.move-list) {
			flex: 1;
			min-height: 6rem;
		}
	}

	@media (min-width: 760px) and (max-aspect-ratio: 5/6) {
		.review {
			grid-template-columns: minmax(0, min(100%, calc(var(--app-height) - 26rem)));
		}

		.panel {
			position: static;
			max-height: none;
		}
	}
</style>
