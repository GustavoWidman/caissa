<script lang="ts">
	import { untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery } from 'svelte/reactivity';
	import { slide } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import { coachShapes, marksToShapes, marksToSquareClasses } from '#lib/board/overlays.ts';
	import { findMarks, type OverlayKind } from '#lib/chess/overlays.ts';
	import { sanOf } from '#lib/chess/position.ts';
	import type { Color, GameResult, Score, SquareName } from '#lib/chess/types.ts';
	import type { GameSession } from '#lib/game/session.svelte.ts';
	import { ASSIST_LABELS, newGame } from '#lib/game/setup.ts';
	import { ASSIST_KEYS } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Clock from '#lib/ui/Clock.svelte';
	import CoachBubble from '#lib/ui/CoachBubble.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import MoveList from '#lib/ui/MoveList.svelte';
	import PlayerBar from '#lib/ui/PlayerBar.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';
	import type { IconName } from '#lib/ui/icons.ts';
	import { launch } from '../handoff.ts';

	interface Props {
		session: GameSession;
	}

	let { session }: Props = $props();

	const desktop = new MediaQuery('(min-width: 760px)');
	const OVERLAYS: readonly OverlayKind[] = ['undefended', 'pinned', 'checkable', 'trapped'];
	const COACH_HUE = 150;
	const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');

	/**
	 * The colour at the bottom: yours against a bot, the setup's choice on a shared device. The
	 * page mounts a new Game for each session, so reading it once is enough.
	 */
	const home: Color = untrack(() =>
		session.humanColor !== 'both'
			? session.humanColor
			: session.record.white.kind === 'human' && session.record.white.name === 'Friend'
				? 'black'
				: 'white'
	);

	let orientation = $state<Color>(home);
	let aidsOpen = $state(false);
	let menuOpen = $state(false);
	let confirmResign = $state(false);
	let resultOpen = $state(false);
	let now = $state(Date.now());

	const record = $derived(session.record);
	const phase = $derived(session.phase);
	const over = $derived(phase.kind === 'over' ? phase.result : null);

	const sans = $derived(record.moves.map((uci, i) => sanOf(session.fens[i]!, uci)));
	const moveItems = $derived(
		sans.map((san, i) => ({
			san,
			class: session.active.annotations ? (session.judgements.get(i)?.class ?? null) : null
		}))
	);

	const lastMove = $derived.by(() => {
		const uci = record.moves[session.ply - 1];
		return uci ? ([uci.slice(0, 2), uci.slice(2, 4)] as [SquareName, SquareName]) : null;
	});

	const marks = $derived.by(() => {
		const kinds = new Set(OVERLAYS.filter((kind) => session.active[kind]));
		return kinds.size ? findMarks(session.fen, kinds) : [];
	});

	const lastMoveClass = $derived(
		(session.active.annotations && session.judgements.get(session.ply - 1)?.class) || null
	);

	const shapes = $derived.by(() => {
		const out = marksToShapes(marks);
		if (lastMoveClass && lastMove)
			out.push(annotationShape(lastMove[1], lastMoveClass, orientation));
		if (phase.kind === 'coach' && session.isLive) out.push(...coachShapes(phase.note.shapes));
		else if (session.hint?.fen === session.fen) out.push(...coachShapes(session.hint.note.shapes));
		else if (session.coachNote?.plies === session.ply)
			out.push(...coachShapes(session.coachNote.note.shapes));
		return out;
	});

	/** The bot's line shows for a few seconds, then gets out of the board's way. */
	let speech = $state<string | null>(null);
	$effect(() => {
		const line = session.speech;
		speech = line;
		if (!line) return;
		const timer = setTimeout(() => (speech = null), 5000);
		return () => clearTimeout(timer);
	});

	/** The last score seen, so the bar holds still while the next position is analysed. */
	let shownScore = $state<Score | null>(null);
	$effect(() => {
		const score = session.evaluations.get(session.fen)?.score;
		if (score) shownScore = score;
	});

	$effect(() => {
		if (!session.clockRunning) return;
		const timer = setInterval(() => (now = Date.now()), 100);
		return () => clearInterval(timer);
	});

	// The card opens a beat after the last move, so the move and the bot's line land first.
	let sawEnd = untrack(() => session.phase.kind === 'over');
	$effect(() => {
		if (!over || sawEnd) return;
		sawEnd = true;
		const timer = setTimeout(() => (resultOpen = true), 700);
		return () => clearTimeout(timer);
	});

	function player(color: Color) {
		const p = record[color];
		return {
			name: p.name,
			rating: p.kind === 'bot' ? p.rating : null,
			hue: p.kind === 'bot' ? session.bot?.hue : undefined,
			isBot: p.kind === 'bot'
		};
	}

	const TERMINATION: Readonly<Record<GameResult['termination'], string>> = {
		checkmate: 'by checkmate',
		resignation: 'by resignation',
		timeout: 'on time',
		stalemate: 'by stalemate',
		insufficient: 'by insufficient material',
		threefold: 'by repetition',
		'fifty-move': 'by the fifty-move rule',
		agreement: 'by agreement',
		aborted: ''
	};

	const resultTitle = $derived.by(() => {
		if (!over) return '';
		if (over.termination === 'aborted') return 'Game aborted';
		if (over.winner === null) return 'Draw';
		if (session.humanColor === over.winner) return 'You won';
		if (session.humanColor === 'both') return `${over.winner === 'white' ? 'White' : 'Black'} won`;
		return `${session.bot?.name ?? 'Your opponent'} won`;
	});

	function resign() {
		menuOpen = false;
		if (settings.current.confirmResign) confirmResign = true;
		else session.resign();
	}

	function offerDraw() {
		menuOpen = false;
		void session.offerDraw();
	}

	function abort() {
		menuOpen = false;
		session.abort();
	}

	function rematch() {
		void launch(
			newGame({
				bot: session.bot ?? null,
				color: home,
				timeControl: record.timeControl,
				assists: $state.snapshot(session.active),
				playerName: settings.current.playerName
			})
		);
	}

	function onkeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (target?.closest('input, textarea, select, dialog') || event.metaKey || event.ctrlKey)
			return;
		const last = record.moves.length;
		const actions: Record<string, () => void> = {
			ArrowLeft: () => session.view(session.ply - 1),
			ArrowRight: () => session.view(session.ply + 1),
			ArrowUp: () => session.view(0),
			Home: () => session.view(0),
			ArrowDown: () => session.view(last),
			End: () => session.view(last),
			f: () => (orientation = other(orientation)),
			F: () => (orientation = other(orientation))
		};
		const action = actions[event.key];
		if (!action) return;
		event.preventDefault();
		action();
	}

	const tools = $derived<
		{
			icon: IconName;
			label: string;
			onclick: () => void;
			disabled?: boolean;
			active?: boolean;
		}[]
	>([
		{
			icon: 'hint',
			label: session.hintPending ? 'Thinking' : 'Hint',
			onclick: () => void session.requestHint(),
			disabled: !session.canHint || session.hintPending
		},
		{
			icon: 'undo',
			label: 'Takeback',
			onclick: () => session.takeback(),
			disabled: session.takebackSize === 0
		},
		{ icon: 'flip', label: 'Flip', onclick: () => (orientation = other(orientation)) },
		{
			icon: 'analysis',
			label: 'Aids',
			onclick: () => (aidsOpen = true),
			active: ASSIST_KEYS.some((key) => session.active[key])
		}
	]);
</script>

<svelte:window {onkeydown} />
<svelte:head>
	<title>{record.white.name} vs {record.black.name} · caissa</title>
</svelte:head>

{#snippet bar(color: Color, edge: 'top' | 'bottom')}
	{@const p = player(color)}
	{@const ms = session.clockMs(color, now)}
	<div class="bar {edge}">
		<PlayerBar
			name={p.name}
			rating={p.rating}
			hue={p.hue}
			{color}
			fen={session.fen}
			active={!over &&
				session.ply === record.moves.length &&
				session.fen.split(' ')[1] === color[0]}
		>
			{#snippet clock()}
				{#if ms !== null}
					<Clock
						{ms}
						{color}
						running={session.clockRunning && session.liveFen.split(' ')[1] === color[0]}
					/>
				{/if}
			{/snippet}
		</PlayerBar>
		{#if p.isBot && speech}
			{#key speech}
				<p class="speech">{speech}</p>
			{/key}
		{/if}
	</div>
{/snippet}

{#snippet board()}
	<div class="board-wrap">
		<Board
			fen={session.fen}
			{orientation}
			movable={session.movable}
			{lastMove}
			{lastMoveClass}
			{shapes}
			squareClasses={marksToSquareClasses(marks)}
			onmove={(uci) => session.move(uci)}
		/>
		{#if !session.isLive}
			<button class="live-chip" type="button" onclick={() => session.view(record.moves.length)}>
				<Icon name="last" size={16} />
				Back to game
			</button>
		{/if}
	</div>
{/snippet}

{#snippet boardRow()}
	<div class="board-row">
		{#if session.active.evalBar}
			<!-- On a phone the bar takes a row above the board, so it slides in rather than jumping. -->
			<div
				class="eval"
				transition:slide={{ duration: desktop.current || prefersReducedMotion.current ? 0 : 200 }}
			>
				<EvalBar
					score={shownScore}
					{orientation}
					direction={desktop.current ? 'vertical' : 'horizontal'}
				/>
			</div>
		{/if}
		{@render board()}
	</div>
{/snippet}

{#snippet coach()}
	{#if phase.kind === 'coach'}
		<CoachBubble
			name="Coach"
			hue={COACH_HUE}
			tone={phase.note.tone}
			headline={phase.note.headline}
			body={phase.note.body}
			moveClass={phase.moveClass}
		>
			{#snippet actions()}
				<Button variant="primary" size="sm" icon="undo" onclick={() => session.retry()}>
					Try again
				</Button>
				<Button size="sm" onclick={() => session.continue()}>Continue</Button>
			{/snippet}
		</CoachBubble>
	{:else if session.hint && session.hint.fen === session.liveFen}
		<CoachBubble
			name="Coach"
			hue={COACH_HUE}
			tone="neutral"
			headline={session.hint.note.headline}
			body={session.hint.note.body}
		/>
	{:else if session.notice}
		<CoachBubble
			name={session.bot?.name ?? 'Coach'}
			hue={session.bot?.hue ?? COACH_HUE}
			tone="neutral"
			headline={session.notice}
		/>
	{:else if session.coachNote}
		<CoachBubble
			name="Coach"
			hue={COACH_HUE}
			tone={session.coachNote.note.tone}
			headline={session.coachNote.note.headline}
			body={session.coachNote.note.body}
			moveClass={session.coachNote.moveClass}
		/>
	{/if}
{/snippet}

{#snippet endActions()}
	{#if over && over.termination !== 'aborted'}
		<Button variant="primary" href={resolve('/review/[id]', { id: record.id })} icon="analysis">
			Game review
		</Button>
	{/if}
	<Button onclick={rematch} icon="flip">Rematch</Button>
	<Button variant="ghost" onclick={() => goto(resolve('/play'))} icon="pawn">
		{session.bot ? 'New bot' : 'New game'}
	</Button>
{/snippet}

{#snippet gameActions()}
	<Button variant="ghost" size="sm" icon="handshake" onclick={offerDraw}>Offer draw</Button>
	{#if session.canAbort}
		<Button size="sm" icon="close" onclick={abort}>Abort</Button>
	{:else}
		<Button size="sm" icon="flag" onclick={resign}>Resign</Button>
	{/if}
{/snippet}

<div class="stage">
	{#if desktop.current}
		<div class="game desktop">
			<div class="board-col">
				{@render bar(other(orientation), 'top')}
				{@render boardRow()}
				{@render bar(orientation, 'bottom')}
			</div>
			<aside class="side card">
				<div class="moves">
					<MoveList moves={moveItems} ply={session.ply} onjump={(p) => session.view(p)} />
				</div>
				<div class="coach-area">{@render coach()}</div>
				{#if over}
					<div class="result-line">
						<strong>{resultTitle}</strong>
						{TERMINATION[over.termination]}
					</div>
					<div class="end-actions">{@render endActions()}</div>
				{:else}
					<div class="tools">
						{#each tools as tool (tool.icon)}
							<button
								type="button"
								class="tool"
								class:on={tool.active}
								disabled={tool.disabled}
								onclick={tool.onclick}
							>
								<Icon name={tool.icon} size={20} />
								<span>{tool.label}</span>
							</button>
						{/each}
					</div>
					<div class="game-actions">{@render gameActions()}</div>
				{/if}
			</aside>
		</div>
	{:else}
		<div class="game phone" class:with-eval={session.active.evalBar}>
			{@render bar(other(orientation), 'top')}
			{@render boardRow()}
			{@render bar(orientation, 'bottom')}
			<div class="strip">
				<MoveList moves={moveItems} ply={session.ply} onjump={(p) => session.view(p)} />
			</div>
			<div class="coach-area">{@render coach()}</div>
			{#if over}
				<div class="phone-end">
					<p class="result-line"><strong>{resultTitle}</strong> {TERMINATION[over.termination]}</p>
					<div class="end-actions">{@render endActions()}</div>
				</div>
			{:else}
				<nav class="toolbar" aria-label="Game controls">
					{#each tools as tool (tool.icon)}
						<button
							type="button"
							class="tool"
							class:on={tool.active}
							disabled={tool.disabled}
							onclick={tool.onclick}
						>
							<Icon name={tool.icon} size={22} />
							<span>{tool.label}</span>
						</button>
					{/each}
					<button type="button" class="tool" onclick={() => (menuOpen = true)}>
						<Icon name="more" size={22} />
						<span>More</span>
					</button>
				</nav>
			{/if}
		</div>
	{/if}
</div>

<Sheet bind:open={aidsOpen} title="Aids">
	{#if session.rated}
		<p class="sheet-note">Turning on any aid leaves this game unrated.</p>
	{/if}
	{#each ASSIST_KEYS as key (key)}
		<Toggle
			label={ASSIST_LABELS[key]}
			checked={session.active[key]}
			onchange={(on) => session.setAssist(key, on)}
		/>
	{/each}
</Sheet>

<Sheet bind:open={menuOpen} title="Game">
	<div class="menu">{@render gameActions()}</div>
</Sheet>

<Dialog
	bind:open={confirmResign}
	title="Resign this game?"
	confirmLabel="Resign"
	danger
	onconfirm={() => session.resign()}
/>

{#if resultOpen && over}
	<div class="result-scrim" role="presentation" onclick={() => (resultOpen = false)}></div>
	<div class="result card" role="dialog" aria-modal="false" aria-labelledby="result-title">
		<button
			class="result-close"
			type="button"
			aria-label="Close"
			onclick={() => (resultOpen = false)}
		>
			<Icon name="close" size={18} />
		</button>
		<h2 id="result-title">{resultTitle}</h2>
		{#if TERMINATION[over.termination]}<p class="result-how">
				{TERMINATION[over.termination]}
			</p>{/if}
		<div class="result-actions">{@render endActions()}</div>
	</div>
{/if}

<style>
	.stage {
		container-type: inline-size;
	}

	.game {
		--bar: 3.25rem;
	}

	.bar {
		position: relative;
		display: flex;
		align-items: center;
		min-width: 0;
	}

	.bar > :global(.player) {
		flex: 1;
	}

	.speech {
		position: absolute;
		left: 3.25rem;
		z-index: 40;
		max-width: min(22rem, calc(100% - 4rem));
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: 600;
		pointer-events: none;
		animation: pop var(--dur-slow) var(--ease-spring) both;
	}

	.bar.top .speech {
		top: calc(100% - 0.25rem);
	}

	.bar.bottom .speech {
		bottom: calc(100% - 0.25rem);
	}

	.board-wrap {
		position: relative;
		width: 100%;
		min-width: 0;
	}

	.live-chip {
		position: absolute;
		left: 50%;
		bottom: var(--space-3);
		z-index: 30;
		translate: -50% 0;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-2) var(--space-3);
		border: 0;
		border-radius: var(--radius-sm);
		background: var(--text);
		color: var(--bg);
		font-weight: 700;
		font-size: var(--text-sm);
		cursor: pointer;
	}

	.coach-area:empty {
		display: none;
	}

	.tool {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		min-width: 0;
		padding: var(--space-1) 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text-muted);
		font-size: var(--text-xs);
		font-weight: 650;
		cursor: pointer;
		transition:
			background-color var(--dur-fast),
			color var(--dur-fast),
			scale var(--dur-fast);
	}

	.tool:hover:not(:disabled) {
		background: var(--surface-2);
		color: var(--text);
	}

	.tool:active:not(:disabled) {
		scale: 0.94;
	}

	.tool:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.tool.on {
		color: var(--primary);
	}

	.result-line {
		color: var(--text-muted);
	}

	.result-line strong {
		color: var(--text);
	}

	.end-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	/*
	 * Desktop: board between the player bars, side panel. The eval bar hangs in the left gutter,
	 * which is always there, so turning it on moves nothing.
	 */
	.desktop {
		--pad: var(--space-5);
		--side: clamp(16rem, 30cqw, 23rem);
		--gap: var(--space-3);
		--gutter: calc(var(--pad) + 20px + var(--space-2));
		--size: min(
			100cqw - var(--side) - var(--gap) - 2 * var(--gutter),
			100dvh - 2 * var(--pad) - 2 * var(--bar) - 2 * var(--space-2)
		);
		display: grid;
		grid-template-columns: var(--size) var(--side);
		justify-content: center;
		align-items: start;
		gap: var(--gap);
		padding: var(--pad) var(--gutter);
		min-height: 100dvh;
	}

	.desktop .board-row {
		position: relative;
	}

	.desktop .eval {
		position: absolute;
		inset: 0 calc(100% + var(--space-2)) 0 auto;
	}

	.board-col {
		display: grid;
		grid-template-rows: var(--bar) var(--size) var(--bar);
		gap: var(--space-2);
	}

	.side {
		display: flex;
		flex-direction: column;
		height: calc(var(--size) + 2 * var(--bar) + 2 * var(--space-2));
		overflow: hidden;
	}

	.moves {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		padding-top: var(--space-2);
	}

	.moves :global(.move-list) {
		flex: 1;
		min-height: 0;
	}

	.side .coach-area {
		padding: var(--space-3);
		border-top: 1px solid var(--border);
	}

	.side .tools {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-1);
		padding: var(--space-2);
		border-top: 1px solid var(--border);
	}

	.side .tool {
		min-height: 3.25rem;
	}

	.game-actions {
		display: flex;
		justify-content: center;
		gap: var(--space-2);
		padding: 0 var(--space-2) var(--space-2);
	}

	.side .result-line {
		padding: var(--space-3) var(--space-4) 0;
		border-top: 1px solid var(--border);
	}

	.side .end-actions {
		padding: var(--space-3) var(--space-4) var(--space-4);
	}

	/* Phone: full-width board, move strip and a bottom toolbar. */
	.phone {
		--eval-row: 0px;
		--size: min(
			100cqw,
			100dvh - var(--tabbar-height) - var(--safe-bottom) - var(--safe-top) - 2 * var(--bar) -
				var(--eval-row) - 7.5rem
		);
		display: flex;
		flex-direction: column;
		min-height: calc(100dvh - var(--tabbar-height) - var(--safe-bottom));
		padding-top: var(--safe-top);
	}

	.phone.with-eval {
		--eval-row: calc(18px + var(--space-2));
	}

	.phone .bar {
		height: var(--bar);
		padding: 0 var(--space-3);
	}

	.phone .board-row {
		align-self: center;
		width: var(--size);
	}

	.phone .eval {
		padding-bottom: var(--space-2);
	}

	.strip {
		border-block: 1px solid var(--border);
		background: var(--surface);
	}

	.phone .coach-area {
		padding: var(--space-3) var(--space-3) 0;
	}

	.toolbar {
		margin-top: auto;
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: var(--space-1);
		padding: var(--space-2) var(--space-2) var(--space-3);
	}

	.toolbar .tool {
		min-height: 3rem;
	}

	.phone-end {
		margin-top: auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-3);
	}

	.menu {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-2);
		padding-bottom: var(--space-3);
	}

	.sheet-note {
		color: var(--text-muted);
		font-size: var(--text-sm);
		padding-bottom: var(--space-2);
	}

	.result-scrim {
		position: fixed;
		inset: 0;
		z-index: 90;
		background: color-mix(in srgb, var(--bg) 55%, transparent);
		animation: fade var(--dur) var(--ease) both;
	}

	.result {
		position: fixed;
		left: 50%;
		top: 50%;
		z-index: 91;
		translate: -50% -50%;
		width: min(22rem, calc(100vw - 2rem));
		padding: var(--space-6) var(--space-5) var(--space-5);
		text-align: center;
		animation: pop var(--dur-slow) var(--ease-spring) both;
	}

	.result h2 {
		font-size: var(--text-2xl);
	}

	.result-how {
		margin-top: var(--space-1);
		color: var(--text-muted);
	}

	.result-actions {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		margin-top: var(--space-5);
	}

	.result-close {
		position: absolute;
		top: var(--space-2);
		right: var(--space-2);
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text-muted);
		cursor: pointer;
	}

	@keyframes pop {
		from {
			opacity: 0;
			scale: 0.94;
		}
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
	}
</style>
