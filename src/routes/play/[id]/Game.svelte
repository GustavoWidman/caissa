<script lang="ts" module>
	/** The new game a rematch opened, and what its bot opens with in place of a greeting. */
	let rematched: { readonly id: string; readonly line: string } | null = null;
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { fly } from 'svelte/transition';
	import { duration, easeIn, easeOut } from '#lib/ui/motion.ts';
	import { resolve } from '$app/paths';
	import { go } from '#lib/shell/navigate.ts';
	import Board from '#lib/board/Board.svelte';
	import BoardScreen from '#lib/board/BoardScreen.svelte';
	import { coachShapes, marksToShapes } from '#lib/board/overlays.ts';
	import { inPlay, type CoachNote } from '#lib/coach/index.ts';
	import { findMarks, type OverlayKind } from '#lib/chess/overlays.ts';
	import { isCheck, sanOf, turnOf } from '#lib/chess/position.ts';
	import type { Color, GameResult, Score, SquareName, Uci } from '#lib/chess/types.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import { CAISSA_FACE, botFace } from '#lib/bots/faces.ts';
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
	import ClassBadge from '#lib/ui/ClassBadge.svelte';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';
	import ConnectionChip from '#lib/ui/ConnectionChip.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EvalBar from '#lib/ui/EvalBar.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import MoveList from '#lib/ui/MoveList.svelte';
	import Notation from '#lib/ui/Notation.svelte';
	import OpeningName from '#lib/ui/OpeningName.svelte';
	import PlayerBar from '#lib/ui/PlayerBar.svelte';
	import Popover from '#lib/ui/Popover.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import SpeechArea from '#lib/ui/SpeechArea.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import Toolbar, { type Tool } from '#lib/ui/Toolbar.svelte';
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
	let optionsOpen = $state(false);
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

	/** Asks before resigning where the settings say so; pressed again, the question goes away. */
	function resign() {
		if (confirmResign) return void (confirmResign = false);
		if (settings.current.confirmResign) confirmResign = true;
		else resignNow();
	}

	function resignNow() {
		if (online) online.resign();
		else session.resign();
	}

	function offerDraw() {
		optionsOpen = false;
		if (online) online.offerDraw();
		else void session.offerDraw();
	}

	function abort() {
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
		void launch(game);
	}

	const reopened = untrack(() => (rematched?.id === record.id ? rematched.line : null));
	/**
	 * What the bot says: on a rematch, its line for meeting again in place of its greeting. The
	 * result card says its last line, so it is quiet once the game is over.
	 */
	const said = $derived(
		over
			? null
			: reopened && session.speech === session.bot?.lines.greet
				? reopened
				: session.speech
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
			aids: { run: () => (optionsOpen = true) },
			evalBar: toggle('evalBar'),
			undefended: toggle('undefended'),
			pinned: toggle('pinned'),
			checkable: toggle('checkable'),
			trapped: toggle('trapped'),
			draw: { run: () => (confirmDraw = true), when: playing },
			resign: { run: () => (confirmResign = true), when: () => !over },
			review: {
				run: () => go(resolve('/review/[id]', { id: record.id })),
				when: () => over?.termination !== 'aborted'
			},
			rematch: { run: rematch },
			newGame: { run: () => go(resolve('/play')) }
		}
	});

	const premoveCount = $derived(session.premoves.length);

	/** The controls of the screen's tools, which the questions they ask stand by. */
	const control = (name: string) =>
		document.querySelector(`[data-region="controls"] [aria-label="${name}"]`);

	/** The game's four tools a player reaches for most; Options holds the rest. */
	const tools = $derived<Tool[]>([
		{ icon: 'more', label: 'Options', onclick: () => (optionsOpen = true) },
		session.canAbort
			? { icon: 'close', label: 'Abort', onclick: abort, disabled: !!over }
			: { icon: 'flag', label: 'Resign', onclick: resign, disabled: !!over },
		{
			icon: 'hint',
			label: 'Hint',
			onclick: () => void session.requestHint(),
			disabled: !session.canHint || session.hintPending,
			busy: session.hintPending
		},
		{ icon: 'undo', label: 'Takeback', onclick: takeback, disabled: !canTakeback() }
	]);

	/** What the game leads to once it is over, in place of its tools: the first leads. */
	const endTools = $derived<Tool[]>([
		...(over && over.termination !== 'aborted'
			? [
					{
						icon: 'analysis' as const,
						label: 'Game review',
						href: resolve('/review/[id]', { id: record.id }),
						on: true
					}
				]
			: []),
		{
			icon: 'flip',
			label: rematchLabel,
			onclick: rematch,
			disabled: online?.offers.rematch === 'me'
		},
		{ icon: 'pawn', label: session.bot ? 'New bot' : 'New game', href: resolve('/play') }
	]);

	/**
	 * A line said over the board: by the bot, or by Caissa, who coaches, answers for the game
	 * and says whose move it is. A headline leads a coach's note; actions answer a question.
	 */
	interface Said {
		readonly key: string;
		readonly who: 'bot' | 'caissa';
		readonly headline?: string;
		readonly moveClass?: MoveClass | null;
		readonly text?: string;
		/** The side whose moves the line names, which colours its figurines. */
		readonly mover?: Color | null;
		/** The answer a question carries: its button's word, and the name it gives the button. */
		readonly actions?: readonly {
			label: string;
			name?: string;
			run: () => void;
			primary?: boolean;
		}[];
	}

	/** The last two lines said, oldest first. */
	let log = $state<Said[]>([]);
	let saidCount = 0;
	function say(line: Omit<Said, 'key'>) {
		log = [...log.slice(-1), { ...line, key: `said-${++saidCount}` }];
	}

	$effect(() => {
		const line = said;
		if (line) untrack(() => say({ who: 'bot', text: line }));
	});

	const noteLine = (note: CoachNote, moveClass?: MoveClass | null, mover?: Color) => {
		const { headline, body } = inPlay(note);
		return { who: 'caissa' as const, headline, text: body, moveClass, mover };
	};
	/** What Caissa or the bot has to say of the game: a note, a hint, or a notice. */
	const note = $derived.by(() => {
		if (phase.kind === 'coach')
			return { ref: phase.note, line: noteLine(phase.note, phase.moveClass) };
		const { hint, notice, coachNote } = session;
		if (hint && hint.fen === session.liveFen)
			return { ref: hint.note, line: noteLine(hint.note, null, turnOf(hint.fen)) };
		if (notice)
			return {
				ref: notice,
				line: { who: session.bot ? ('bot' as const) : ('caissa' as const), text: notice }
			};
		if (coachNote)
			return { ref: coachNote.note, line: noteLine(coachNote.note, coachNote.moveClass) };
		return null;
	});
	let lastNote: unknown = null;
	$effect(() => {
		const next = note;
		if (!next || next.ref === lastNote) return;
		lastNote = next.ref;
		untrack(() => say(next.line));
	});

	/** Who a side is, said in the game's terms: you, the opponent by name, or a colour. */
	function who(color: Color): string {
		if (session.humanColor === 'both') return color === 'white' ? 'White' : 'Black';
		if (color === session.humanColor) return 'You';
		return session.opponentName ?? (color === 'white' ? 'White' : 'Black');
	}

	const liveTurn = $derived(turnOf(session.liveFen));
	/** What is going on in the game, said where nothing else is. */
	const status = $derived.by(() => {
		const moving = who(liveTurn);
		const turn =
			session.humanColor === 'both'
				? `${moving} to move`
				: moving === 'You'
					? 'Your move'
					: session.bot
						? `${moving} is thinking`
						: `${moving}’s move`;
		const last = record.moves.length - 1;
		if (last < 0) {
			const first = session.humanColor === 'both' ? 'White moves first' : null;
			const side = session.humanColor === 'white' ? 'White' : 'Black';
			return { turn, line: first ?? `You play ${side}`, san: null, mover: null };
		}
		const mover = session.moverAt(last);
		return { turn, line: `${who(mover)} played`, san: sans[last]!, mover };
	});

	const timeLabel = $derived.by(() => {
		const control = record.timeControl;
		if (!control) return 'No clock';
		const minutes = control.initialMs / 60_000;
		return control.incrementMs ? `${minutes} + ${control.incrementMs / 1000}` : `${minutes} min`;
	});

	const heading = $derived(
		session.humanColor === 'both'
			? 'Friend on this device'
			: `vs ${session.opponentName ?? 'Friend'}`
	);

	/** A question the friend asks, answered from the controls, in place of the tools. */
	interface Question {
		readonly key: string;
		readonly answers: readonly { label: string; run: () => void; primary?: boolean }[];
	}

	/**
	 * What waits on the player, said by Caissa, newest last: a question with one answer carries
	 * its button; the friend's offers, with two, are answered from the controls.
	 */
	const asks = $derived.by(() => {
		const lines: Said[] = [];
		let question: Question | null = null;
		const ask = (key: string, text: string, action?: NonNullable<Said['actions']>[number]) =>
			lines.push({ key, who: 'caissa', text, actions: action ? [action] : undefined });
		if (!session.isLive)
			ask('earlier', 'An earlier move is on the board.', {
				label: 'Back to game',
				run: () => session.view(record.moves.length),
				primary: true
			});
		if (online) {
			const { offers, claims } = online;
			if (over && over.termination !== 'error') {
				if (offers.rematch === 'peer')
					ask('rematch', `${friendName} wants a rematch.`, {
						label: 'No thanks',
						run: () => online.answerRematch(false)
					});
				else if (offers.rematch === 'me')
					ask('rematch', `Rematch offered. Waiting for ${friendName}.`);
			} else if (!over) {
				if (claims.flag)
					ask('claim', `${friendName} ran out of time.`, {
						label: 'Claim the win',
						run: () => online.claimFlag(),
						primary: true
					});
				else if (claims.abandon)
					ask('claim', `${friendName} left the game.`, {
						label: 'Claim the win',
						run: () => online.claimAbandon(),
						primary: true
					});
				if (offers.draw?.by === 'peer') {
					ask('draw', `${friendName} offers a draw.`);
					question = {
						key: 'draw',
						answers: [
							{ label: 'Decline', run: () => online.answerDraw(false) },
							{ label: 'Accept', run: () => online.answerDraw(true), primary: true }
						]
					};
				} else if (offers.draw?.by === 'me') ask('draw', 'You offered a draw.');
				if (offers.takeback?.by === 'peer') {
					ask('takeback', `${friendName} asks to take back their last move.`);
					question = {
						key: 'takeback',
						answers: [
							{ label: 'Refuse', run: () => online.answerTakeback(false) },
							{ label: 'Allow', run: () => online.answerTakeback(true), primary: true }
						]
					};
				} else if (offers.takeback?.by === 'me')
					ask('takeback', `Waiting for ${friendName} to allow it.`, {
						label: 'Cancel',
						name: 'Cancel the takeback',
						run: () => online.cancelTakeback()
					});
			}
		}
		if (premoveCount && !over)
			ask('premoves', `${premoveCount} ${premoveCount === 1 ? 'premove' : 'premoves'} queued.`, {
				label: 'Cancel',
				name: 'Cancel premoves',
				run: () => session.cancelPremoves()
			});
		return { lines, question };
	});

	/** Caissa's word on the game: whose move it is and the last move, or how it ended. */
	const word = $derived.by((): Said => {
		if (ended)
			return {
				key: 'result',
				who: 'caissa',
				headline: resultTitle,
				text: ended.termination === 'error' && online ? stopped : TERMINATION[ended.termination]
			};
		return {
			key: 'state',
			who: 'caissa',
			// A sentence of its own, for the line about the last move to follow it.
			headline: `${status.turn}.`,
			text: status.san ? `${status.line} ${status.san}` : status.line,
			mover: status.mover
		};
	});

	/**
	 * What stands over the board: what was said, then Caissa's word on the game where no bot
	 * speaks or once it is over, then what waits on the player.
	 */
	const lines = $derived.by(() => {
		const out = [...log];
		if (!session.bot || ended || !out.length) out.push(word);
		return [...out, ...asks.lines];
	});

	/** Who said the newest line. */
	const speaker = $derived.by(() => {
		const bot = session.bot;
		const botColor = session.botColor;
		if (lines.at(-1)?.who === 'bot' && bot && botColor)
			return { name: bot.name, face: player(botColor).face ?? CAISSA_FACE, mood: botMood?.mood };
		return { name: 'Caissa', face: CAISSA_FACE };
	});
</script>

<svelte:head>
	<title>{record.white.name} vs {record.black.name} · caissa</title>
</svelte:head>

{#snippet bar(color: Color, slim: boolean, named: boolean)}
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
		{slim}
		{named}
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

{#snippet evaluation()}
	<EvalBar
		score={shownScore}
		{orientation}
		direction={desktop.current ? 'vertical' : 'horizontal'}
	/>
{/snippet}

{#snippet sayLine(line: Said)}
	<div class="said" class:ask={line.actions?.length} role={line.actions ? 'status' : undefined}>
		<p class="said-words">
			{#if line.headline}
				<strong
					class="said-head"
					style:color={line.moveClass ? MOVE_CLASSES[line.moveClass].color : undefined}
				>
					{#if line.moveClass}<ClassBadge moveClass={line.moveClass} size={16} />{/if}
					<Notation text={line.headline} color={line.mover ?? undefined} />
				</strong>
			{/if}
			{#if line.text}
				<span class="said-text"><Notation text={line.text} color={line.mover ?? undefined} /></span>
			{/if}
		</p>
		{#each line.actions ?? [] as action (action.label)}
			<Button
				size="sm"
				variant={action.primary ? 'primary' : 'secondary'}
				aria-label={action.name}
				onclick={action.run}
			>
				{action.label}
			</Button>
		{/each}
	</div>
{/snippet}

{#snippet speech()}
	<SpeechArea {lines} {speaker} line={sayLine} />
{/snippet}

{#snippet coachActions(size: 'sm' | 'lg')}
	<Button {size} icon="next" onclick={() => session.continue()}>Continue</Button>
	<Button variant="primary" {size} icon="undo" onclick={() => session.retry()}>Try again</Button>
{/snippet}

{#snippet endChoice()}
	<Toolbar label="After the game" tools={endTools} />
{/snippet}

<!-- While the result card is open, its choices are the card's alone. -->
{#snippet cardChoice()}{/snippet}

{#snippet coachChoice()}
	{@render coachActions('lg')}
{/snippet}

{#snippet questionChoice()}
	{#each asks.question?.answers ?? [] as answer (answer.label)}
		<Button size="lg" variant={answer.primary ? 'primary' : 'secondary'} onclick={answer.run}>
			{answer.label}
		</Button>
	{/each}
{/snippet}

<BoardScreen
	screen="game"
	evaluation={session.active.evalBar ? evaluation : undefined}
	speech={desktop.current ? undefined : speech}
	messageFirst
	--desk-message="10.5rem"
	--desk-controls="4.5rem"
>
	{#snippet opponent()}{@render bar(other(orientation), !desktop.current, true)}{/snippet}
	<!-- A phone's own row names its player only where no clock marks it as theirs. -->
	{#snippet own()}
		{@render bar(orientation, !desktop.current, desktop.current || !record.timeControl)}
	{/snippet}

	{#snippet board()}
		<Board
			fen={session.fen}
			line={shownLine}
			{orientation}
			movable={session.movable}
			{lastMove}
			{lastMoveClass}
			ending={over ? { result: over, fen: session.liveFen } : null}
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
				data-repeat
			/>
			<MoveList moves={moveItems} ply={session.ply} onjump={(p) => session.view(p)} />
			<IconButton
				icon="next"
				label="Next move"
				size="lg"
				disabled={session.ply >= record.moves.length}
				onclick={() => session.view(session.ply + 1)}
				data-repeat
			/>
		{:else}
			<span class="no-moves">Starting position</span>
		{/if}
	{/snippet}

	{#snippet message()}{@render speech()}{/snippet}

	{#snippet controls()}
		<Toolbar
			label="Game controls"
			{tools}
			decision={ending === 'choices'
				? endChoice
				: ending === 'card'
					? cardChoice
					: phase.kind === 'coach'
						? coachChoice
						: asks.question
							? questionChoice
							: undefined}
			decisionKey={ending ?? (phase.kind === 'coach' ? 'coach' : asks.question?.key)}
		/>
	{/snippet}

	{#snippet head()}
		<div class="heading">
			<h2>{heading}</h2>
			<p class="terms">{timeLabel}{session.rated ? ' · Rated' : ''}</p>
		</div>
		{#if online}<ConnectionChip state={online.connection} />{/if}
	{/snippet}

	{#snippet panel()}
		<div class="opening"><Icon name="book" size={16} /><OpeningName fens={shownLine} /></div>
		<MoveList moves={moveItems} ply={session.ply} onjump={(p) => session.view(p)} />
	{/snippet}
</BoardScreen>

<Sheet bind:open={optionsOpen} title="Options">
	<div class="menu">
		<Button
			size="lg"
			icon="flip"
			onclick={() => {
				optionsOpen = false;
				orientation = other(orientation);
			}}
		>
			Flip board
		</Button>
		<Button size="lg" icon="handshake" disabled={!playing()} onclick={offerDraw}>Offer draw</Button>
	</div>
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

<Popover
	bind:open={confirmResign}
	title="Resign this game?"
	anchor={() => control('Resign')}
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
	{#if session.maiaError}
		<p class="maia-error">{session.maiaError}</p>
	{/if}
</Dialog>

<Popover
	bind:open={confirmDraw}
	title="Offer a draw?"
	anchor={() => control('Offer draw')}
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
	.no-moves {
		flex: 1;
		color: var(--text-faint);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		text-align: center;
	}

	.maia-error {
		margin-top: var(--space-2);
		color: var(--text-muted);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		overflow-wrap: anywhere;
		-webkit-user-select: text;
		user-select: text;
		-webkit-touch-callout: default;
	}

	/* A line in its bubble: a headline over a sentence, or a question and its one answer. */
	.said {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		height: 100%;
	}

	.said-words {
		flex: 1;
		min-width: 0;
	}

	/* The headline runs into what follows it, bold, in the colour of the move's class. */
	.said-head {
		color: var(--text-strong);
		font-weight: var(--weight-bold);
	}

	.said-head :global(.badge) {
		display: inline-flex;
		margin-right: var(--space-1);
		vertical-align: -0.1875rem;
	}

	.said.ask :global(.button) {
		flex: none;
	}

	.heading {
		display: flex;
		flex-direction: column;
		gap: var(--space-half);
		min-width: 0;
	}

	.heading h2 {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.terms {
		color: var(--text-faint);
		font-size: var(--text-xs);
	}

	/* The opening heads the moves, as a caption over the list. */
	.opening {
		display: flex;
		align-items: center;
		gap: var(--space-1);
		padding-left: var(--space-4);
		border-bottom: 1px solid var(--border);
		color: var(--text-faint);
	}

	.opening > :global(.opening) {
		flex: 1;
		padding-left: var(--space-1);
	}

	.menu {
		display: grid;
		gap: var(--space-2);
		padding-bottom: var(--space-3);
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
