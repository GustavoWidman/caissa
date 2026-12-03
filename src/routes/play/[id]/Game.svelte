<script lang="ts">
	import { untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery } from 'svelte/reactivity';
	import { slide } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import { coachShapes, marksToShapes } from '#lib/board/overlays.ts';
	import { findMarks, type OverlayKind } from '#lib/chess/overlays.ts';
	import { isCheck, sanOf, turnOf } from '#lib/chess/position.ts';
	import type { Color, GameResult, Score, SquareName, Uci } from '#lib/chess/types.ts';
	import { botFace } from '#lib/bots/faces.ts';
	import { playerFace } from '#lib/faces/own.ts';
	import { nextMood, type MoodState } from '#lib/game/mood.ts';
	import type { GameSession } from '#lib/game/session.svelte.ts';
	import { ASSIST_LABELS, newGame } from '#lib/game/setup.ts';
	import TypedMove from '#lib/keys/TypedMove.svelte';
	import { MoveTyping, useShortcuts, type Action } from '#lib/keys/shortcuts.svelte.ts';
	import type { OnlineMatch } from '#lib/online/index.ts';
	import { ASSIST_KEYS, type AssistKey } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Clock from '#lib/ui/Clock.svelte';
	import CoachBubble from '#lib/ui/CoachBubble.svelte';
	import ConnectionChip from '#lib/ui/ConnectionChip.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import MoveList from '#lib/ui/MoveList.svelte';
	import OpeningName from '#lib/ui/OpeningName.svelte';
	import PlayerBar from '#lib/ui/PlayerBar.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Speech from '#lib/ui/Speech.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';
	import type { IconName } from '#lib/ui/icons.ts';
	import { termRows } from '../../p/lobby.ts';
	import { launch } from '../handoff.ts';
	import ResultCard from './ResultCard.svelte';

	interface Props {
		session: GameSession;
		/** The match, for a game against a friend on another device. */
		match?: OnlineMatch;
	}

	let props: Props = $props();
	/**
	 * The game on screen, read once: the page mounts this component anew for each session, and
	 * code outside it, like the shortcuts sheet, may still call into it as the page moves on.
	 */
	const session = untrack(() => props.session);
	const online = untrack(() => props.match ?? null);

	const desktop = new MediaQuery('(min-width: 760px)');
	const OVERLAYS: readonly OverlayKind[] = ['undefended', 'pinned', 'checkable', 'trapped'];
	const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');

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
	let confirmDraw = $state(false);
	let maiaInfo = $state(false);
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
	const shownLine = $derived(session.fens.slice(0, session.ply + 1));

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

	/** The bot's mood, stepped on every change so it keeps its standing between positions. */
	let botMood = $state<MoodState | null>(null);
	$effect(() => {
		const botColor = session.botColor;
		if (!botColor) return;
		const { fens, liveFen } = session;
		const moves = record.moves.length;
		const last = moves - 1;
		const input = {
			botColor,
			result: over,
			score:
				(session.evaluations.get(liveFen) ?? session.evaluations.get(fens[last]!))?.score ?? null,
			yourMove:
				last >= 0 && session.moverAt(last) === session.humanColor
					? (session.judgements.get(last)?.class ?? null)
					: null,
			check: isCheck(liveFen) ? turnOf(liveFen) : null
		};
		botMood = nextMood(
			untrack(() => botMood),
			input
		);
	});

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

	const endedBefore = untrack(() => session.phase.kind === 'over');
	/** On a phone against a bot, Caissa and the bot speak in the room above the board. */
	const talkAbove = $derived(!desktop.current && session.vsBot);

	function player(color: Color) {
		const p = record[color];
		return {
			name: p.name,
			rating: p.kind === 'bot' ? p.rating : null,
			face: playerFace(p, settings.current.face),
			mood: p.kind === 'bot' ? (botMood?.mood ?? 'neutral') : 'neutral',
			isBot: p.kind === 'bot',
			status: p.kind === 'friend' && online && !online.peerPresent && !over ? 'Away' : undefined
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
		aborted: '',
		abandoned: 'as the opponent left',
		error: ''
	};

	const resultTitle = $derived.by(() => {
		if (!over) return '';
		if (over.termination === 'aborted') return 'Game aborted';
		if (over.termination === 'error') return 'Game stopped';
		if (over.winner === null) return 'Draw';
		if (session.humanColor === over.winner) return 'You won';
		if (session.humanColor === 'both') return `${over.winner === 'white' ? 'White' : 'Black'} won`;
		return `${session.opponentName ?? 'Your opponent'} won`;
	});

	function resign() {
		menuOpen = false;
		if (settings.current.confirmResign) confirmResign = true;
		else resignNow();
	}

	function resignNow() {
		if (online) online.resign();
		else session.resign();
	}

	function offerDraw() {
		menuOpen = false;
		if (online) online.offerDraw();
		else void session.offerDraw();
	}

	function abort() {
		menuOpen = false;
		if (online) online.abort();
		else session.abort();
	}

	const play = (uci: Uci) => (online ? online.move(uci) : session.move(uci));

	function takeback() {
		if (online) online.requestTakeback();
		else session.takeback();
	}

	const canTakeback = () => (online ? online.canRequestTakeback : session.takebackSize > 0);

	/** The terms both players locked in, from this side, for a game against a friend. */
	const locked = $derived.by(() => {
		const lock = online?.lobby.lock;
		if (!online || !lock) return [];
		return termRows(lock.terms, lock.terms, online.role, session.opponentName ?? 'Friend');
	});

	const friendName = $derived(session.opponentName ?? 'Your friend');
	/** Why a game against a friend ended with an error, in the players' terms. */
	const stopped = $derived(
		`Your board and ${friendName}’s stopped matching, so the game ended here.`
	);
	const rematchLabel = $derived(
		!online
			? 'Rematch'
			: online.offers.rematch === 'me'
				? 'Rematch offered'
				: online.offers.rematch === 'peer'
					? 'Accept rematch'
					: 'Rematch'
	);

	function rematch() {
		if (online) return online.offerRematch();
		void launch(
			newGame({
				bot: session.bot ?? null,
				color: home,
				timeControl: record.timeControl,
				assists: $state.snapshot(session.active),
				playerName: settings.current.playerName
			}),
			{ replace: true }
		);
	}

	const typing = new MoveTyping(
		() => (session.isLive && session.phase.kind === 'human' ? session.liveFen : null),
		(uci) => play(uci)
	);
	const toggle = (key: AssistKey): Action => ({
		run: () => session.setAssist(key, !session.active[key]),
		// Each device runs the aids both players locked in, and nothing else.
		when: () => !online
	});
	// Against a friend, a draw may be offered on their turn too.
	const playing = () =>
		session.phase.kind === 'human' ||
		session.phase.kind === 'bot' ||
		(!!online && session.phase.kind === 'remote');

	useShortcuts({
		screen: () => (over ? 'over' : 'game'),
		typing,
		actions: {
			back: { run: () => session.view(session.ply - 1) },
			forward: { run: () => session.view(session.ply + 1) },
			start: { run: () => session.view(0) },
			end: { run: () => session.view(record.moves.length) },
			flip: { run: () => (orientation = other(orientation)) },
			hint: {
				run: () => void session.requestHint(),
				when: () => session.canHint && !session.hintPending
			},
			takeback: { run: takeback, when: canTakeback },
			cancel: { run: () => session.cancelPremoves(), when: () => session.premoves.length > 0 },
			aids: { run: () => (aidsOpen = true) },
			evalBar: toggle('evalBar'),
			undefended: toggle('undefended'),
			pinned: toggle('pinned'),
			checkable: toggle('checkable'),
			trapped: toggle('trapped'),
			draw: { run: () => (confirmDraw = true), when: playing },
			resign: { run: () => (confirmResign = true), when: () => !over },
			review: {
				run: () => goto(resolve('/review/[id]', { id: record.id })),
				when: () => over?.termination !== 'aborted'
			},
			rematch: { run: rematch },
			newGame: { run: () => goto(resolve('/play')) }
		}
	});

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
			onclick: takeback,
			disabled: !canTakeback()
		},
		{ icon: 'flip', label: 'Flip', onclick: () => (orientation = other(orientation)) },
		{
			icon: online ? 'lock' : 'analysis',
			label: online ? 'Terms' : 'Aids',
			onclick: () => (aidsOpen = true),
			active: !online && ASSIST_KEYS.some((key) => session.active[key])
		}
	]);
</script>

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
			face={p.face}
			mood={p.mood}
			status={p.status}
			{color}
			fen={session.fen}
			active={!over &&
				session.ply === record.moves.length &&
				session.fen.split(' ')[1] === color[0]}
		>
			{#snippet badge()}
				{#if p.isBot && session.maiaDown}
					<button type="button" class="bar-chip warning" onclick={() => (maiaInfo = true)}>
						<Icon name="alert" size={14} />
						Stockfish
					</button>
				{/if}
				{#if color === session.humanColor && session.premoves.length}
					<button type="button" class="bar-chip" onclick={() => session.cancelPremoves()}>
						<Icon name="close" size={14} />
						Cancel premoves
					</button>
				{/if}
			{/snippet}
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
		{#if p.isBot && !(talkAbove && edge === 'top')}
			<div class="speech-anchor">{@render speech('above')}</div>
		{/if}
	</div>
{/snippet}

<!-- The result card says the bot's last line, so the bubble stays quiet once it opens. -->
{#snippet speech(placement: 'above' | 'inline')}
	<Speech line={over && !endedBefore ? null : session.speech} {placement} />
{/snippet}

{#snippet board()}
	<div class="board-wrap">
		<Board
			fen={session.fen}
			line={shownLine}
			{orientation}
			movable={session.movable}
			{lastMove}
			{lastMoveClass}
			{shapes}
			premoves={session.premoves}
			onpremove={(session.vsBot || session.vsRemote) && settings.current.premoves
				? (uci) => session.premove(uci)
				: undefined}
			oncancelpremoves={() => session.cancelPremoves()}
			onmove={play}
		/>
		<TypedMove {typing} />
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

{#snippet prompt(text: string, actions?: { label: string; run: () => void; primary?: boolean }[])}
	<div class="prompt" role="status">
		<p>{text}</p>
		{#if actions?.length}
			<div class="prompt-actions">
				{#each actions as action (action.label)}
					<Button size="sm" variant={action.primary ? 'primary' : 'secondary'} onclick={action.run}>
						{action.label}
					</Button>
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

{#snippet prompts()}
	{#if online}
		{@const { offers, claims } = online}
		{#if over?.termination === 'error'}
			{@render prompt(stopped)}
		{:else if over}
			<!-- The rematch button, the one a game against a bot ends with, accepts an offer. -->
			{#if offers.rematch === 'peer'}
				{@render prompt(`${friendName} wants a rematch.`, [
					{ label: 'No thanks', run: () => online.answerRematch(false) }
				])}
			{:else if offers.rematch === 'me'}
				{@render prompt(`Rematch offered. Waiting for ${friendName}.`)}
			{/if}
		{:else}
			{#if claims.flag}
				{@render prompt(`${friendName} ran out of time.`, [
					{ label: 'Claim the win', run: () => online.claimFlag(), primary: true }
				])}
			{:else if claims.abandon}
				{@render prompt(`${friendName} left the game.`, [
					{ label: 'Claim the win', run: () => online.claimAbandon(), primary: true }
				])}
			{/if}
			{#if offers.draw?.by === 'peer'}
				{@render prompt(`${friendName} offers a draw.`, [
					{ label: 'Accept', run: () => online.answerDraw(true), primary: true },
					{ label: 'Decline', run: () => online.answerDraw(false) }
				])}
			{:else if offers.draw?.by === 'me'}
				{@render prompt('You offered a draw.')}
			{/if}
			{#if offers.takeback?.by === 'peer'}
				{@render prompt(`${friendName} asks to take back their last move.`, [
					{ label: 'Allow', run: () => online.answerTakeback(true), primary: true },
					{ label: 'Refuse', run: () => online.answerTakeback(false) }
				])}
			{:else if offers.takeback?.by === 'me'}
				{@render prompt(`Waiting for ${friendName} to allow the takeback.`, [
					{ label: 'Cancel', run: () => online.cancelTakeback() }
				])}
			{/if}
		{/if}
	{/if}
{/snippet}

{#snippet coachActions(size: 'sm' | 'lg')}
	<Button {size} icon="next" onclick={() => session.continue()}>Continue</Button>
	<Button variant="primary" {size} icon="undo" onclick={() => session.retry()}>Try again</Button>
{/snippet}

{#snippet bubbleActions()}
	{@render coachActions('sm')}
{/snippet}

{#snippet coach(withActions: boolean, variant: 'card' | 'speech' = 'card')}
	{#if phase.kind === 'coach'}
		<CoachBubble
			tone={phase.note.tone}
			headline={phase.note.headline}
			body={phase.note.body}
			moveClass={phase.moveClass}
			actions={withActions ? bubbleActions : undefined}
			{variant}
		/>
	{:else if session.hint && session.hint.fen === session.liveFen}
		<CoachBubble
			tone="neutral"
			headline={session.hint.note.headline}
			body={session.hint.note.body}
			{variant}
		/>
	{:else if session.notice}
		<CoachBubble
			name={session.bot?.name}
			face={session.bot ? botFace(session.bot.id, session.bot.rating) : undefined}
			tone="neutral"
			headline={session.notice}
			{variant}
		/>
	{:else if session.coachNote}
		<CoachBubble
			tone={session.coachNote.note.tone}
			headline={session.coachNote.note.headline}
			body={session.coachNote.note.body}
			moveClass={session.coachNote.moveClass}
			{variant}
		/>
	{/if}
{/snippet}

{#snippet endActions(size: 'md' | 'lg')}
	{#if over && over.termination !== 'aborted'}
		<Button
			variant="primary"
			{size}
			href={resolve('/review/[id]', { id: record.id })}
			icon="analysis"
		>
			Game review
		</Button>
	{/if}
	<Button {size} onclick={rematch} icon="flip" disabled={online?.offers.rematch === 'me'}>
		{rematchLabel}
	</Button>
	<Button {size} onclick={() => goto(resolve('/play'))} icon="pawn">
		{session.bot ? 'New bot' : 'New game'}
	</Button>
{/snippet}

{#snippet gameActions(size: 'md' | 'lg')}
	<Button {size} icon="handshake" onclick={offerDraw}>Offer draw</Button>
	{#if session.canAbort}
		<Button {size} icon="close" onclick={abort}>Abort</Button>
	{:else}
		<Button {size} icon="flag" onclick={resign}>Resign</Button>
	{/if}
{/snippet}

<!-- On a phone the moves sit under the board, stepped through with the arrows at either end. -->
{#snippet strip()}
	{#if record.moves.length}
		<button
			type="button"
			class="step"
			aria-label="Previous move"
			disabled={session.ply === 0}
			onclick={() => session.view(session.ply - 1)}
		>
			<Icon name="prev" size={24} />
		</button>
		<MoveList moves={moveItems} ply={session.ply} onjump={(p) => session.view(p)} />
		<button
			type="button"
			class="step"
			aria-label="Next move"
			disabled={session.ply >= record.moves.length}
			onclick={() => session.view(session.ply + 1)}
		>
			<Icon name="next" size={24} />
		</button>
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
				{#if online}
					<div class="online-status">
						<ConnectionChip state={online.connection} />
						<button type="button" class="lock-chip" onclick={() => (aidsOpen = true)}>
							<Icon name="lock" size={14} />
							Terms locked
						</button>
					</div>
				{/if}
				<div class="moves">
					<OpeningName fens={shownLine} />
					<MoveList moves={moveItems} ply={session.ply} onjump={(p) => session.view(p)} />
				</div>
				<div class="coach-area">{@render prompts()}{@render coach(true)}</div>
				{#if over}
					<div class="result-line">
						<strong>{resultTitle}</strong>
						{TERMINATION[over.termination]}
					</div>
					<div class="end-actions">{@render endActions('md')}</div>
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
					<div class="game-actions">{@render gameActions('md')}</div>
				{/if}
			</aside>
		</div>
	{:else}
		<div class="game phone" class:with-eval={session.active.evalBar}>
			{#if talkAbove}
				<div class="talk">
					<div class="talk-stack">
						{@render coach(false, 'speech')}
						{#if player(other(orientation)).isBot}{@render speech('inline')}{/if}
					</div>
				</div>
			{/if}
			<div class="board-block">
				{@render bar(other(orientation), 'top')}
				{@render boardRow()}
				{@render bar(orientation, 'bottom')}
			</div>
			<div class="strip">{@render strip()}</div>
			{#if !talkAbove}
				<div class="coach-area">{@render prompts()}{@render coach(false)}</div>
			{/if}
			{#if over}
				<div class="phone-end">
					<p class="result-line"><strong>{resultTitle}</strong> {TERMINATION[over.termination]}</p>
					<div class="end-actions">{@render endActions('lg')}</div>
				</div>
			{:else if phase.kind === 'coach'}
				<div class="decision">{@render coachActions('lg')}</div>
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
							<Icon name={tool.icon} size={24} />
							<span>{tool.label}</span>
						</button>
					{/each}
					<button type="button" class="tool" onclick={() => (menuOpen = true)}>
						<Icon name="more" size={24} />
						<span>More</span>
					</button>
				</nav>
			{/if}
		</div>
	{/if}
</div>

<Sheet bind:open={aidsOpen} title={online ? 'Terms' : 'Aids'}>
	{#if online}
		<p class="sheet-note"><Icon name="lock" size={14} /> Locked for the whole game.</p>
		<dl class="locked">
			{#each locked as row (row.key)}
				<div>
					<dt>{row.label}</dt>
					<dd>{row.value}</dd>
				</div>
			{/each}
		</dl>
	{:else if session.rated}
		<p class="sheet-note">Turning on any aid leaves this game unrated.</p>
	{/if}
	{#if !online}
		{#each ASSIST_KEYS as key (key)}
			<Toggle
				label={ASSIST_LABELS[key]}
				checked={session.active[key]}
				onchange={(on) => session.setAssist(key, on)}
			/>
		{/each}
	{/if}
</Sheet>

<Sheet bind:open={menuOpen} title="Game">
	<div class="menu">{@render gameActions('lg')}</div>
</Sheet>

<Dialog
	bind:open={confirmResign}
	title="Resign this game?"
	confirmLabel="Resign"
	danger
	onconfirm={resignNow}
/>

<Dialog
	bind:open={maiaInfo}
	title="Maia didn’t load"
	confirmLabel="Reload"
	cancelLabel="Keep playing"
	onconfirm={() => location.reload()}
>
	<p>
		{session.bot?.name ?? 'The bot'} plays with Stockfish until Maia loads, so its moves are less like
		a person’s. A reload tries again, and the game carries on from here.
	</p>
</Dialog>

<Dialog
	bind:open={confirmDraw}
	title="Offer a draw?"
	confirmLabel="Offer draw"
	onconfirm={offerDraw}
/>

{#if over && !endedBefore}
	<ResultCard
		{session}
		headline={resultTitle}
		how={over.termination === 'error' && online ? stopped : TERMINATION[over.termination]}
		onrematch={rematch}
		{rematchLabel}
		rematchDisabled={online?.offers.rematch === 'me'}
	/>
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

	.speech-anchor {
		position: absolute;
		inset: 0 0 auto;
	}

	.phone .speech-anchor {
		inset-inline: var(--space-3);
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

	.tool {
		--icon-stroke: 2.1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3px;
		min-width: 0;
		padding: var(--space-1) 0;
		border: 0;
		border-radius: var(--radius-lg);
		background: none;
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: 700;
		cursor: pointer;
		transition:
			background-color var(--dur-fast),
			color var(--dur-fast),
			scale var(--dur-fast),
			opacity var(--dur) var(--ease);
	}

	@media (hover: hover) {
		.tool:hover:not(:disabled) {
			background: var(--surface-2);
			color: var(--text);
		}
	}

	.tool:active:not(:disabled) {
		scale: 0.94;
	}

	.tool:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}

	.tool.on {
		color: light-dark(color-mix(in srgb, var(--primary-edge) 75%, var(--text)), var(--primary));
	}

	.result-line {
		color: var(--text-muted);
	}

	.result-line strong {
		color: var(--text);
	}

	.end-actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}

	.end-actions > :global(:first-child:nth-last-child(3)) {
		grid-column: 1 / -1;
	}

	.desktop {
		--pad: var(--space-5);
		/* Room over the top bar for what the opponent says. */
		--say: var(--space-6);
		--side: clamp(16rem, 30cqw, 23rem);
		--gap: var(--space-3);
		--gutter: calc(var(--pad) + 20px + var(--space-2));
		--size: min(
			100cqw - var(--side) - var(--gap) - 2 * var(--gutter),
			var(--app-height) - 2 * var(--pad) - var(--say) - 2 * var(--bar) - 2 * var(--space-2)
		);
		display: grid;
		grid-template-columns: var(--size) var(--side);
		justify-content: center;
		align-items: start;
		gap: var(--gap);
		padding: calc(var(--pad) + var(--say)) var(--gutter) var(--pad);
		min-height: var(--app-height);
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

	@media (max-aspect-ratio: 5/6) {
		.desktop {
			--side-height: 18rem;
			--size: min(
				100cqw - 2 * var(--gutter),
				var(--app-height) - 2 * var(--pad) - var(--say) - 2 * var(--bar) - 2 * var(--space-2) -
					var(--gap) - var(--side-height)
			);
			grid-template-columns: var(--size);
		}

		.side {
			height: max(
				var(--side-height),
				var(--app-height) - 2 * var(--pad) - var(--say) - var(--size) - 2 * var(--bar) - 2 *
					var(--space-2) - var(--gap)
			);
		}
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

	.side .coach-area:empty {
		display: none;
	}

	.side .tools {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-1);
		padding: var(--space-2);
		border-top: 1px solid var(--border);
	}

	.side .tool {
		min-height: 3.5rem;
		background: var(--surface-2);
	}

	@media (hover: hover) {
		.side .tool:hover:not(:disabled) {
			background: var(--surface-3);
		}
	}

	.game-actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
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

	.phone {
		--eval-row: 0px;
		--strip: 3rem;
		--controls: 4.25rem;
		--size: min(
			100cqw,
			var(--app-height) - var(--status-bar) - var(--navbar-height) - var(--safe-bottom) -
				var(--strip) - 2 * var(--bar) - var(--eval-row) - var(--controls)
		);
		display: flex;
		flex-direction: column;
		min-height: var(--app-height);
		padding: calc(var(--status-bar) + var(--navbar-height)) 0 var(--safe-bottom);
	}

	.phone.with-eval {
		--eval-row: calc(18px + var(--space-2));
	}

	/*
	 * The board spans the screen, and the height it leaves goes above it against a bot and below
	 * it against a person. Above, the bot's words appear over its bar and Caissa speaks from the
	 * right, her bubble standing on the bot's bar and growing upwards rather than scrolling, so a
	 * note never moves the board. Below, a person's offers show.
	 */
	.talk {
		position: relative;
		flex: 1 1 0;
	}

	/* Caissa's note, then the bot's line right over its bar, the two standing on the bar. */
	.talk-stack {
		position: absolute;
		inset: auto var(--space-3) 0;
		z-index: 2;
		display: flex;
		flex-direction: column;
		pointer-events: none;
	}

	.talk-stack > :global(.coach) {
		margin: 0 0 var(--space-1) var(--space-5);
		pointer-events: auto;
	}

	.board-block {
		display: flex;
		flex-direction: column;
	}

	.phone > .coach-area {
		flex: 1 1 0;
		min-height: 0;
		overflow-y: auto;
	}

	.phone .bar {
		height: var(--bar);
		padding: 0 var(--space-3);
	}

	.phone .board-row {
		--board-radius: 0;
		align-self: center;
		width: var(--size);
	}

	.phone .eval {
		padding: 0 var(--space-3) var(--space-2);
	}

	/* The moves under the board, empty until the first one and as tall either way. */
	.strip {
		display: flex;
		align-items: center;
		height: var(--strip);
		padding-inline: var(--space-1);
	}

	.strip :global(.move-list) {
		flex: 1;
		min-width: 0;
	}

	.step {
		--icon-stroke: 2.25;
		flex: none;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		padding: 0;
		border: 0;
		border-radius: var(--radius-lg);
		background: none;
		color: var(--text-muted);
		transition:
			background-color var(--dur-fast),
			opacity var(--dur) var(--ease);
	}

	.step:disabled {
		opacity: 0.3;
	}

	@media (hover: hover) {
		.step:hover:not(:disabled) {
			background: var(--surface-2);
			color: var(--text);
		}
	}

	.step:active:not(:disabled) {
		background: var(--surface-2);
	}

	/* A small button beside a player's name, big enough for a thumb. */
	.bar-chip {
		--icon-stroke: 2.25;
		align-self: center;
		display: inline-flex;
		align-items: center;
		gap: 3px;
		min-height: 1.75rem;
		padding: 0 var(--space-2) 0 var(--space-1);
		border: 0;
		border-radius: var(--radius-sm);
		background: var(--surface-3);
		color: var(--text);
		font-size: var(--text-xs);
		font-weight: 700;
		white-space: nowrap;
		cursor: pointer;
	}

	.bar-chip.warning {
		background: color-mix(in srgb, var(--warning) 16%, transparent);
		color: var(--warning);
	}

	.phone .coach-area {
		padding: var(--space-3);
	}

	.phone .coach-area:empty {
		padding: 0;
	}

	.toolbar {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: var(--space-1);
		padding: var(--space-1) var(--space-2) var(--space-2);
	}

	.decision {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3) var(--space-3);
	}

	.toolbar .tool {
		min-height: 3.25rem;
	}

	.phone-end {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-3);
	}

	.menu {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
		padding-bottom: var(--space-3);
	}

	.online-status {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border-bottom: 1px solid var(--border);
	}

	.lock-chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: 2px var(--space-2);
		border: 0;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		color: var(--text-muted);
		font-size: var(--text-xs);
		font-weight: 650;
		cursor: pointer;
	}

	@media (hover: hover) {
		.lock-chip:hover {
			color: var(--text);
		}
	}

	.prompt {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2) var(--space-3);
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-md);
		background: var(--surface-2);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.prompt + .prompt,
	.prompt + :global(*) {
		margin-top: var(--space-2);
	}

	.prompt-actions {
		display: flex;
		gap: var(--space-2);
	}

	.locked {
		display: grid;
		margin: 0 0 var(--space-3);
	}

	.locked div {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) 0;
		border-bottom: 1px solid var(--border);
	}

	.locked dt {
		color: var(--text-muted);
	}

	.locked dd {
		margin: 0;
		font-weight: 650;
		text-align: right;
	}

	.sheet-note {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		color: var(--text-muted);
		font-size: var(--text-sm);
		padding-bottom: var(--space-2);
	}
</style>
