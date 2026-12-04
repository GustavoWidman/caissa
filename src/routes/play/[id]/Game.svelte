<script lang="ts" module>
	/** The new game a rematch opened, and what its bot opens with in place of a greeting. */
	let rematched: { readonly id: string; readonly line: string } | null = null;
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { fly } from 'svelte/transition';
	import { duration, easeIn, easeOut } from '#lib/ui/motion.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Board from '#lib/board/Board.svelte';
	import BoardScreen from '#lib/board/BoardScreen.svelte';
	import { coachShapes, marksToShapes } from '#lib/board/overlays.ts';
	import { findMarks, type OverlayKind } from '#lib/chess/overlays.ts';
	import { isCheck, sanOf, turnOf } from '#lib/chess/position.ts';
	import type { Color, GameResult, Score, SquareName, Uci } from '#lib/chess/types.ts';
	import { botFace } from '#lib/bots/faces.ts';
	import { REMATCH_LINES } from '#lib/bots/index.ts';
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
	import Chip from '#lib/ui/Chip.svelte';
	import CoachBubble from '#lib/ui/CoachBubble.svelte';
	import ConnectionChip from '#lib/ui/ConnectionChip.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import MoveList from '#lib/ui/MoveList.svelte';
	import OpeningName from '#lib/ui/OpeningName.svelte';
	import PlayerBar from '#lib/ui/PlayerBar.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Speech from '#lib/ui/Speech.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import Toolbar, { type Tool } from '#lib/ui/Toolbar.svelte';
	import Avatar from '#lib/ui/Avatar.svelte';
	import { annotationShape } from '#lib/ui/classes.ts';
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
	/** How long a game that ended on the board shows its last move before the result. */
	const REVEAL_MS = 700;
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
	/**
	 * Whether a note shows in Caissa's place. On a phone the bot's line then waits rather than
	 * sitting under it, so the message area holds one note, whole.
	 */
	const noted = $derived(
		phase.kind === 'coach' ||
			session.hint?.fen === session.liveFen ||
			!!session.notice ||
			!!session.coachNote
	);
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
	/**
	 * Whether the screen shows the game's end: the result card, the result in the message area
	 * and the end's choices in the controls, all at once. A resignation or an agreement shows
	 * it at once; a game that ended on the board waits a moment, so its last move is seen.
	 */
	let revealed = $state(untrack(() => session.phase.kind === 'over'));
	$effect(() => {
		if (!over || revealed) return;
		// At once for an ending asked for, so its card takes over from the question that ended it.
		if (['resignation', 'agreement', 'aborted'].includes(over.termination))
			return void (revealed = true);
		const timer = setTimeout(() => (revealed = true), REVEAL_MS);
		return () => clearTimeout(timer);
	});
	const ended = $derived(over && revealed ? over : null);
	/** Whether the result card has closed, so its choices move to the controls. */
	let cardClosed = $state(false);
	const ending = $derived(ended && (endedBefore || cardClosed) ? 'choices' : ended ? 'card' : null);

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

	/** A rematch swaps colours, and its bot speaks as one who has just played the player. */
	function rematch() {
		if (online) return online.offerRematch();
		const game = newGame({
			bot: session.bot ?? null,
			color: other(home),
			timeControl: record.timeControl,
			assists: session.active,
			playerName: settings.current.playerName
		});
		const outcome =
			over?.winner === null ? 'drew' : over?.winner === session.botColor ? 'won' : 'lost';
		rematched = { id: game.id, line: REMATCH_LINES[outcome] };
		void launch(game, { replace: true });
	}

	const reopened = untrack(() => (rematched?.id === record.id ? rematched.line : null));
	/** What the bot says: on a rematch, its line for meeting again in place of its greeting. */
	const said = $derived(
		reopened && session.speech === session.bot?.lines.greet ? reopened : session.speech
	);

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

	const premoveCount = $derived(session.premoves.length);

	const tools = $derived<Tool[]>([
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
			on: !online && ASSIST_KEYS.some((key) => session.active[key])
		}
	]);
	const phoneTools = $derived<Tool[]>([
		...tools,
		{ icon: 'more', label: 'More', onclick: () => (menuOpen = true) }
	]);
</script>

<svelte:head>
	<title>{record.white.name} vs {record.black.name} · caissa</title>
</svelte:head>

{#snippet bar(color: Color)}
	{@const p = player(color)}
	{@const ms = session.clockMs(color, now)}
	<PlayerBar
		name={p.name}
		rating={p.rating}
		face={p.face}
		mood={p.mood}
		status={p.status}
		{color}
		fen={session.fen}
		active={!over && session.ply === record.moves.length && session.fen.split(' ')[1] === color[0]}
	>
		{#snippet badge()}
			{#if p.isBot && session.maiaDown}
				<Chip tone="warning" icon="alert" onclick={() => (maiaInfo = true)}>Stockfish</Chip>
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
{/snippet}

<!--
	The bot speaks in the message area, its face beside the line. The result card says its last
	line, so the bubble stays quiet once it opens.
-->
{#snippet speech()}
	<Speech line={over && !endedBefore ? null : said} placement="inline" {speaker} />
{/snippet}

{#snippet speaker()}
	{@const p = player(session.botColor ?? other(home))}
	<Avatar name={p.name} face={p.face} mood={p.mood} size={32} />
{/snippet}

{#snippet evaluation()}
	<EvalBar
		score={shownScore}
		{orientation}
		direction={desktop.current ? 'vertical' : 'horizontal'}
	/>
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

{#snippet coach(withActions: boolean, variant: 'card' | 'speech')}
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

{#snippet endActions(size: 'md' | 'lg', icons: boolean)}
	{#if over && over.termination !== 'aborted'}
		<Button
			variant="primary"
			{size}
			href={resolve('/review/[id]', { id: record.id })}
			icon={icons ? 'analysis' : undefined}
		>
			Game review
		</Button>
	{/if}
	<Button
		{size}
		onclick={rematch}
		icon={icons ? 'flip' : undefined}
		disabled={online?.offers.rematch === 'me'}
	>
		{rematchLabel}
	</Button>
	<Button {size} href={resolve('/play')} icon={icons ? 'pawn' : undefined}>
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

{#snippet endChoice()}
	<div class="end-actions">{@render endActions('md', desktop.current)}</div>
{/snippet}

<!-- While the result card is open, its choices are the card's alone. -->
{#snippet cardChoice()}{/snippet}

{#snippet coachChoice()}
	{@render coachActions('lg')}
{/snippet}

{#snippet underTools()}
	<div class="game-actions">{@render gameActions('md')}</div>
{/snippet}

<BoardScreen
	screen="game"
	evaluation={session.active.evalBar ? evaluation : undefined}
	--desk-controls="7.5rem"
>
	{#snippet opponent()}{@render bar(other(orientation))}{/snippet}
	{#snippet own()}{@render bar(orientation)}{/snippet}

	{#snippet board()}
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
	{/snippet}

	<!-- On a phone the moves sit under the board, stepped through with the arrows at either end. -->
	{#snippet strip()}
		{#if record.moves.length}
			<IconButton
				icon="prev"
				label="Previous move"
				size="lg"
				disabled={session.ply === 0}
				onclick={() => session.view(session.ply - 1)}
			/>
			<MoveList moves={moveItems} ply={session.ply} onjump={(p) => session.view(p)} />
			<IconButton
				icon="next"
				label="Next move"
				size="lg"
				disabled={session.ply >= record.moves.length}
				onclick={() => session.view(session.ply + 1)}
			/>
		{/if}
	{/snippet}

	<!--
		What is said stands at the top: the result once the game is over, else Caissa's note and,
		on a phone, the bot's line under it. What asks for an answer stands at the foot.
	-->
	{#snippet message()}
		<div class="voices">
			{#if ended}
				<p class="result-line" in:fly={{ y: 4, duration: duration('base'), easing: easeOut }}>
					<strong>{resultTitle}</strong>
					{TERMINATION[ended.termination]}
				</p>
			{:else}
				{@render coach(desktop.current, desktop.current ? 'card' : 'speech')}
				{#if session.bot && (desktop.current || !noted)}{@render speech()}{/if}
			{/if}
		</div>
		<div class="asks">
			<!-- Clear of the board, so the pieces of the move looked at stay in sight. -->
			{#if !session.isLive}
				{@render prompt('An earlier move is on the board.', [
					{ label: 'Back to game', run: () => session.view(record.moves.length), primary: true }
				])}
			{/if}
			{@render prompts()}
			{#if premoveCount && !over}
				<div
					class="prompt"
					role="status"
					in:fly={{ y: 4, duration: duration('base'), easing: easeOut }}
					out:fly={{ y: 4, duration: duration('fast'), easing: easeIn }}
				>
					<p>
						<span class="count tabular">{premoveCount}</span>
						{premoveCount === 1 ? 'premove' : 'premoves'} queued
					</p>
					<Button size="sm" icon="close" onclick={() => session.cancelPremoves()}>
						Cancel premoves
					</Button>
				</div>
			{/if}
		</div>
	{/snippet}

	{#snippet controls()}
		<Toolbar
			label="Game controls"
			tools={desktop.current ? tools : phoneTools}
			variant={desktop.current ? 'tile' : 'bar'}
			decision={ending === 'choices'
				? endChoice
				: ending === 'card'
					? cardChoice
					: !desktop.current && phase.kind === 'coach'
						? coachChoice
						: undefined}
			decisionKey={ending ?? 'coach'}
			after={desktop.current ? underTools : undefined}
		/>
	{/snippet}

	{#snippet head()}
		{#if online}
			<ConnectionChip state={online.connection} />
			<Chip icon="lock" onclick={() => (aidsOpen = true)}>Terms locked</Chip>
		{:else}
			<OpeningName fens={shownLine} />
		{/if}
	{/snippet}

	{#snippet panel()}
		{#if online}<div class="opening"><OpeningName fens={shownLine} /></div>{/if}
		<MoveList moves={moveItems} ply={session.ply} onjump={(p) => session.view(p)} />
	{/snippet}
</BoardScreen>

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

{#if ended && !endedBefore}
	<ResultCard
		{session}
		headline={resultTitle}
		how={ended.termination === 'error' && online ? stopped : TERMINATION[ended.termination]}
		onrematch={rematch}
		{rematchLabel}
		rematchDisabled={online?.offers.rematch === 'me'}
		onclose={() => (cardClosed = true)}
	/>
{/if}

<style>
	.voices {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	/* What asks for an answer keeps to the foot of the message area. */
	.asks {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		margin-top: auto;
	}

	/* With nothing to ask it takes no room, not even the gap over it. */
	.asks:empty {
		display: none;
	}

	.result-line {
		color: var(--text-muted);
	}

	.result-line strong {
		color: var(--text);
		font-size: var(--text-lg);
	}

	.end-actions {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-2);
	}

	@media (min-width: 760px) {
		.end-actions {
			grid-template-columns: 1fr 1fr;
		}

		.end-actions > :global(:first-child:nth-last-child(3)) {
			grid-column: 1 / -1;
		}
	}

	.game-actions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}

	.opening {
		padding: var(--space-2) var(--space-3) 0;
	}

	.menu {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
		padding-bottom: var(--space-3);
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
		font-weight: var(--weight-medium);
	}

	.prompt-actions {
		display: flex;
		gap: var(--space-2);
	}

	.count {
		font-weight: var(--weight-bold);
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
		font-weight: var(--weight-medium);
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
