<script lang="ts">
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { DrawShape } from '@lichess-org/chessground/draw';
	import type { Key } from '@lichess-org/chessground/types';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { go as open } from '#lib/shell/navigate.ts';
	import EvalGraph, { GRAPH_CLASSES } from '#lib/analysis/EvalGraph.svelte';
	import ReviewSummary from '#lib/analysis/ReviewSummary.svelte';
	import { downloadPgn } from '#lib/analysis/files.ts';
	import { moveLabel, other, signedScore } from '#lib/analysis/format.ts';
	import { RETRY_CLASSES, judgeRetry, verdictOf, type RetryVerdict } from '#lib/analysis/retry.ts';
	import { REVIEW_DEPTH } from '#lib/analysis/runner.ts';
	import { ReviewSession, studentOf } from '#lib/analysis/session.svelte.ts';
	import Board from '#lib/board/Board.svelte';
	import BoardScreen from '#lib/board/BoardScreen.svelte';
	import { coachShapes } from '#lib/board/overlays.ts';
	import { loadOpeningBook, openingAlong, type OpeningBook } from '#lib/chess/openings.ts';
	import { toPgn } from '#lib/chess/pgn.ts';
	import { play, replay, sanOf, turnOf } from '#lib/chess/position.ts';
	import type { Color, Fen, SquareName, Uci } from '#lib/chess/types.ts';
	import type { CoachNote } from '#lib/coach/index.ts';
	import { createAnalyser, createEngine, type Analyser, type Engine } from '#lib/engine/index.ts';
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
	import PlayerBar from '#lib/ui/PlayerBar.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toolbar, { type Tool } from '#lib/ui/Toolbar.svelte';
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

	/** How the coach names a move's class after the move: "♘f3 is best". */
	const CLASS_PHRASE: Readonly<Record<MoveClass, string>> = {
		brilliant: 'brilliant',
		great: 'a great move',
		best: 'best',
		excellent: 'excellent',
		good: 'good',
		book: 'a book move',
		forced: 'forced',
		inaccuracy: 'an inaccuracy',
		mistake: 'a mistake',
		miss: 'a miss',
		blunder: 'a blunder'
	};

	const desktop = new MediaQuery('(min-width: 760px)');
	const session = new ReviewSession();
	/** The summary, or move by move: `?step=moves`, a step pushed within the screen. */
	const mode = $derived(page.url.searchParams.get('step') === 'moves' ? 'moves' : 'summary');
	/** The position the move step went to, until it goes to one at the game's end. */
	let chosen = $state<number | null>(null);
	let flipped = $state(false);
	let retry = $state.raw<Retry>({ kind: 'off' });
	let copied = $state(false);
	let moreOpen = $state(false);
	/** The engine that searches a retried move, started for the first one. */
	let engine: Promise<Engine> | undefined;
	let analyser: Promise<Analyser> | undefined;

	const game = $derived(session.game);
	const review = $derived(session.review);
	const phase = $derived(session.phase);
	const fens = $derived(game ? replay(game.startFen, game.moves) : []);
	const student = $derived(game ? studentOf(game) : 'white');
	const orientation = $derived<Color>(flipped ? other(student) : student);
	const last = $derived(fens.length - 1);
	/**
	 * The position on the board: the start on the summary, which the move step then plays on
	 * from, and in the move step the one it went to, or the game's end, so a move step opened by
	 * a link or a reload shows its position from the first frame.
	 */
	const ply = $derived(mode === 'summary' ? 0 : (chosen ?? last));
	const current = $derived(ply > 0 ? review?.plies[ply - 1] : undefined);
	const progress = $derived(
		phase.kind === 'analysing' ? Math.round((100 * phase.done) / phase.total) : 100
	);

	let book = $state.raw<OpeningBook | null>(null);
	/** The opening the game reached, known from the book before the analysis is. */
	const opening = $derived(book ? openingAlong(book, fens) : undefined);
	/** The opening on the board in the move step. */
	const openingNow = $derived(book ? openingAlong(book, fens.slice(0, ply + 1)) : undefined);

	const analyse = async () => session.load(await getStore(), page.params.id as GameId);

	onMount(() => {
		void loadOpeningBook().then((b) => (book = b));
		void analyse();
		return () => {
			session.dispose();
			void engine?.then((e) => e.dispose()).catch(() => undefined);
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

	/**
	 * What the coach says of the move on the board: the move and its class, then why. A move's
	 * note opens with its class, which the title already names, so the reason follows on.
	 */
	const said = $derived.by((): { headline: string; body: string; mover?: Color } => {
		if (retry.kind === 'off' && current) {
			const reason = current.note.headline.replace(/^[^.]*\.\s*/, '');
			return {
				headline: `${current.san} is ${CLASS_PHRASE[current.judgement.class]}`,
				body: [reason, current.note.body].filter(Boolean).join(' '),
				mover: current.color
			};
		}
		return {
			headline: note.note.headline,
			body: note.note.body,
			mover: retry.kind === 'off' ? undefined : student
		};
	});

	/** Whether the move on the board missed a better one the engine can show. */
	const hasBest = $derived(
		retry.kind === 'off' &&
			current !== undefined &&
			!!current.judgement.best?.pv[0] &&
			current.judgement.best.pv[0] !== current.uci &&
			!ON_TARGET.has(current.judgement.class)
	);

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
	const momentCount = $derived(
		moments.length === 1
			? '1 key moment'
			: `${moments.length === 0 ? 'No' : moments.length} key moments`
	);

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
		chosen = Math.max(0, Math.min(last, target));
	}

	const summaryUrl = $derived(resolve('/review/[id]', { id: page.params.id! }));

	/** Steps through the moves from `target`, pushing the step from the summary. */
	function enter(target: number) {
		go(target);
		if (mode === 'summary') void open(`${summaryUrl}?step=moves`);
	}

	function setRetry(kind: 'trying' | 'shown') {
		retry = { kind, ply: retry.kind === 'off' ? ply : retry.ply };
	}

	function nextMistake() {
		go(nextMoment ?? last);
	}

	function evaluate(fen: Fen) {
		engine ??= createEngine();
		analyser ??= engine.then(createAnalyser);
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

	const flip = () => (flipped = !flipped);

	const stepping = () => mode === 'moves';
	useShortcuts({
		screen: () => 'review',
		actions: {
			back: { run: () => go(ply - 1), when: stepping },
			forward: { run: () => go(ply + 1), when: stepping },
			start: { run: () => go(0), when: stepping },
			end: { run: () => go(last), when: stepping },
			flip: { run: flip },
			nextMoment: { run: nextMistake, when: () => stepping() && nextMoment !== undefined }
		}
	});

	const top = $derived(other(orientation));

	const steps = $derived<Tool[]>([
		{ icon: 'first', label: 'Start', onclick: () => go(0), disabled: ply === 0 },
		{
			icon: 'prev',
			label: 'Previous move',
			caption: 'Previous',
			onclick: () => go(ply - 1),
			disabled: ply === 0,
			repeat: true
		},
		{
			icon: 'next',
			label: 'Next move',
			caption: 'Next',
			onclick: () => go(ply + 1),
			disabled: ply === last,
			repeat: true
		},
		{ icon: 'last', label: 'End', onclick: () => go(last), disabled: ply === last },
		{
			icon: 'alert',
			label: 'Next mistake',
			caption: 'Mistake',
			onclick: nextMistake,
			disabled: nextMoment === undefined
		}
	]);
</script>

<svelte:head><title>Game review · caissa</title></svelte:head>

<NavBar title="Game review" parent={mode === 'moves' ? summaryUrl : resolve('/games')}>
	{#snippet actions()}
		<IconButton icon="more" label="More" size="lg" onclick={() => (moreOpen = true)} />
	{/snippet}
</NavBar>

{#snippet graph()}
	<EvalGraph
		{points}
		total={fens.length}
		marks={graphMarks}
		current={ply}
		{describe}
		onjump={enter}
		live={mode === 'moves'}
	/>
{/snippet}

<!-- On a phone the moves run under the board, the one on the board in the middle. -->
{#snippet movesStrip()}
	<MoveList
		moves={moveItems}
		{ply}
		onjump={go}
		firstColor={turnOf(game!.startFen)}
		firstMoveNumber={Number(game!.startFen.split(' ')[5])}
	/>
{/snippet}

<!--
	A wider screen has the evaluation bar beside the board, and the graph in the card. A phone has
	the graph on the summary, where a tap on it starts the review there, and gives the room over
	the board to the coach.
-->
{#snippet evalBar()}
	<EvalBar {score} {orientation} />
{/snippet}

<!-- The whole summary, analysis state included, shown in full with nothing to scroll. -->
{#snippet summary()}
	<div class="summary-pane">
		<ReviewSummary
			review={session.evaluated ? review : null}
			players={players!}
			{student}
			{graph}
			variant={desktop.current ? 'card' : 'speech'}
		/>
		<div class="analysis">
			{#if phase.kind === 'analysing'}
				<p class="status tabular" role="status">Analysing {progress}%</p>
			{:else if phase.kind === 'failed'}
				<p class="status failed">
					<span role="status">Analysis failed</span>
					<Button size="sm" variant="ghost" onclick={analyse}>Try again</Button>
				</p>
			{:else if phase.kind === 'ready'}
				<p class="status settled">{momentCount}</p>
			{/if}
			<div class="progress" class:done={phase.kind !== 'analysing'} aria-hidden="true">
				<span style:scale="{progress / 100} 1"></span>
			</div>
			<p class="opening-line">
				{#if opening}<span class="eco">{opening.eco}</span> {opening.name}{/if}
			</p>
		</div>
	</div>
{/snippet}

<!-- The evaluation after the move, in plain figures, for the side ahead. -->
{#snippet evalText()}
	{#if score}
		<span class="eval tabular" title="Evaluation">{signedScore(score)}</span>
	{/if}
{/snippet}

{#snippet retryActions()}
	{#if retry.kind === 'off'}
		{#if hasBest}
			<Button onclick={() => setRetry('shown')}>Best</Button>
		{/if}
		{#if canRetry}
			<Button variant="primary" icon="undo" onclick={() => setRetry('trying')}>Retry</Button>
		{/if}
	{:else if retry.kind === 'judged' || retry.kind === 'shown'}
		{#if retry.kind === 'shown' || retry.verdict === 'miss'}
			<Button icon="undo" onclick={() => setRetry('trying')}>Try again</Button>
		{/if}
		{#if retry.kind === 'judged' && retry.verdict !== 'best'}
			<Button onclick={() => setRetry('shown')}>Best</Button>
		{/if}
		<Button variant="primary" icon="next" onclick={nextMistake}>Next</Button>
	{:else if retry.kind === 'trying'}
		<Button onclick={() => go(ply)}>Cancel</Button>
	{/if}
{/snippet}

<!-- The coach on the move on the board: over a phone's board, or in the card beside a wider one. -->
{#snippet coach(variant: 'card' | 'board')}
	<CoachBubble
		tone={note.note.tone}
		headline={said.headline}
		mover={said.mover}
		body={said.body}
		moveClass={note.moveClass}
		{variant}
		faceSize={48}
	/>
{/snippet}

<!-- On a phone, under the moves: the evaluation and what to do next. -->
{#snippet actionRow()}
	{@render evalText()}
	<div class="panel-actions">{@render retryActions()}</div>
{/snippet}

<!-- The coach in the card, and under it the evaluation there and what to do next. -->
{#snippet coachPanel()}
	<div class="coach-panel">
		{@render coach('card')}
		<div class="panel-foot">
			{@render evalText()}
			<div class="panel-actions">{@render retryActions()}</div>
		</div>
	</div>
{/snippet}

<!-- The review starts once every position has an evaluation, and refines as the analysis runs. -->
{#snippet startChoice()}
	<Button variant="primary" size="lg" block onclick={() => enter(1)} disabled={!session.evaluated}>
		Start review
	</Button>
{/snippet}

<!-- What is said: the coach, move by move, or on a phone the whole summary. -->
{#snippet message()}
	{#if mode === 'moves'}
		{@render coachPanel()}
	{:else}
		{@render summary()}
	{/if}
{/snippet}

{#snippet phoneCoach()}{@render coach('board')}{/snippet}

{#if phase.kind === 'missing'}
	<p class="missing">
		This game is not on this device.
		<Button size="sm" variant="ghost" href={resolve('/games')}>Your games</Button>
	</p>
{:else if game && players}
	{#snippet topBar()}
		<PlayerBar
			name={players[top].name}
			face={players[top].face}
			rating={ratingOf(game[top])}
			color={top}
			fen={view.fen}
		/>
	{/snippet}
	{#snippet ownBar()}
		<PlayerBar
			name={players[orientation].name}
			face={players[orientation].face}
			rating={ratingOf(game[orientation])}
			color={orientation}
			fen={view.fen}
		/>
	{/snippet}

	<!--
		On a phone the move step leaves out the player bars, whom the summary names: the coach speaks
		over the board, and under it come the moves, what to do on the move, and the steps.
	-->
	<BoardScreen
		screen="review"
		phoneBoard={desktop.current || mode === 'moves'}
		opponent={desktop.current ? topBar : undefined}
		own={desktop.current ? ownBar : undefined}
		evaluation={desktop.current ? evalBar : undefined}
		speech={phoneCoach}
		strip={movesStrip}
		actions={actionRow}
		message={desktop.current && mode === 'summary' ? undefined : message}
		--desk-message="13.5rem"
	>
		{#snippet board()}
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
		{/snippet}

		{#snippet controls()}
			<div class="steps" class:keys={!desktop.current && mode === 'moves'}>
				<Toolbar
					label="Review controls"
					tools={steps}
					variant={desktop.current || mode === 'summary' ? 'tile' : 'bar'}
					decision={mode === 'summary' ? startChoice : undefined}
					decisionKey="summary"
				/>
			</div>
		{/snippet}

		{#snippet head()}
			<h1 class="title">Game review</h1>
			<div class="head-tools">
				<span class="head-flip"><IconButton icon="flip" label="Flip board" onclick={flip} /></span>
				<IconButton icon="more" label="More" onclick={() => (moreOpen = true)} />
			</div>
		{/snippet}

		{#snippet panel()}
			{#if mode === 'summary'}
				{@render summary()}
			{:else}
				<div class="panel-graph">{@render graph()}</div>
				<p
					class="panel-opening"
					title={openingNow ? `${openingNow.eco} ${openingNow.name}` : undefined}
				>
					{#if openingNow}
						<span class="eco">{openingNow.eco}</span>
						{openingNow.name}
					{:else}
						<span class="start">Starting position</span>
					{/if}
				</p>
				<MoveList
					moves={moveItems}
					{ply}
					onjump={go}
					firstColor={turnOf(game.startFen)}
					firstMoveNumber={Number(game.startFen.split(' ')[5])}
				/>
			{/if}
		{/snippet}
	</BoardScreen>

	<Sheet bind:open={moreOpen} title="Game">
		<div class="menu">
			<Button
				size="lg"
				icon="flip"
				onclick={() => {
					flip();
					moreOpen = false;
				}}
			>
				Flip board
			</Button>
			<Button size="lg" icon="analysis" href={`${resolve('/analysis')}?game=${game.id}&ply=${ply}`}>
				Analyse
			</Button>
			<Button size="lg" icon={copied ? 'check' : 'copy'} onclick={copyPgn}>
				{copied ? 'Copied' : 'Copy PGN'}
			</Button>
			<Button size="lg" icon="download" onclick={() => downloadPgn(game)}>Download PGN</Button>
		</div>
	</Sheet>
{/if}

<style>
	.missing {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-5);
		color: var(--text-faint);
	}

	@media (max-width: 759px) {
		.missing {
			padding-top: calc(var(--space-2) + var(--status-bar) + var(--navbar-height));
		}
	}

	/* The coach over the evaluation and the buttons. */
	.coach-panel {
		flex: 1 0 auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.panel-foot {
		flex: none;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: var(--touch-target);
		margin-top: auto;
	}

	.panel-actions {
		flex: 1;
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
	}

	/* The evaluation after the move, in figures as bold as the buttons' labels beside it. */
	.eval {
		flex: none;
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-tight);
	}

	.steps {
		display: contents;
	}

	/* A phone's steps, under the row of what to do, are as tall as the row leaves them. */
	.keys :global(.tool) {
		min-height: 0;
	}

	.summary-pane {
		flex: 1 1 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-height: 0;
	}

	/*
	 * On a phone it is as tall as it needs, so the message area knows when it runs longer, and
	 * stands clear of the nav bar over it.
	 */
	@media (max-width: 759px) {
		.summary-pane {
			flex: 1 0 auto;
			padding-top: var(--space-3);
		}
	}

	/* On a short phone its parts close up, so it all still shows. */
	@media (max-width: 759px) and (max-height: 700px) {
		.summary-pane {
			gap: var(--space-2);
			padding-top: 0;
		}

		.analysis .opening-line {
			-webkit-line-clamp: 1;
			line-clamp: 1;
			min-height: calc(var(--text-sm) * var(--leading-snug));
		}
	}

	.analysis {
		flex: none;
		display: grid;
		gap: var(--space-1);
	}

	.status {
		min-height: calc(var(--text-sm) * var(--leading-snug));
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		line-height: var(--leading-snug);
	}

	.settled {
		color: var(--text);
	}

	.failed {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--danger);
	}

	/* The button keeps to the line's height, its hit area reaching past it. */
	.failed :global(.button) {
		margin-block: calc((var(--text-sm) * var(--leading-snug) - 2rem) / 2);
	}

	.progress {
		height: 4px;
		border-radius: var(--radius-full);
		background: var(--surface-3);
		overflow: hidden;
		transition: opacity var(--dur-slow) var(--ease-out);
	}

	.progress.done {
		opacity: 0;
	}

	.progress span {
		display: block;
		height: 100%;
		background: var(--primary);
		transform-origin: left;
		transition: scale var(--dur-data) var(--ease-out);
	}

	/* Two lines are kept for the opening, the most its name takes, so nothing under it moves. */
	.opening-line,
	.panel-opening {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		min-height: calc(2 * var(--text-sm) * var(--leading-snug));
		color: var(--text-muted);
		font-size: var(--text-sm);
		line-height: var(--leading-snug);
	}

	.eco {
		margin-right: var(--space-1);
		color: var(--text-faint);
		font-weight: var(--weight-bold);
	}

	.start {
		color: var(--text-faint);
	}

	.title {
		min-width: 0;
		overflow: hidden;
		font-size: var(--text-xl);
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.head-flip {
		display: contents;
	}

	/* A narrow card keeps the whole title beside Back and More, which has Flip as well. */
	@container (max-width: 960px) {
		.head-flip {
			display: none;
		}

		.title {
			font-size: var(--text-lg);
		}
	}

	.head-tools {
		flex: none;
		display: flex;
		gap: var(--space-half);
	}

	.panel-graph {
		padding: var(--space-3) var(--space-3) 0;
	}

	.menu {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
		padding-bottom: var(--space-3);
	}

	.panel-opening {
		flex: none;
		margin: var(--space-2) var(--space-3) 0;
	}

	@media (min-width: 760px) {
		.summary-pane {
			padding: var(--space-3);
		}
	}
</style>
