<script lang="ts" module>
	/**
	 * The card's entrance: it comes in over --dur-slow, then its title pops over as long again.
	 * Figures that arrive sooner wait for it.
	 */
	const INTRO_MS = 600;
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { ReviewSession } from '#lib/analysis/session.svelte.ts';
	import type { Color } from '#lib/chess/types.ts';
	import { playerFace } from '#lib/faces/own.ts';
	import { nextMood } from '#lib/game/mood.ts';
	import type { GameSession } from '#lib/game/session.svelte.ts';
	import type { MoveClass } from '#lib/review/index.ts';
	import type { GameRecord } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import { playerRating, type PlayerRating } from '#lib/store/rating.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Bubble from '#lib/ui/Bubble.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ClassBadge from '#lib/ui/ClassBadge.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Tally from '#lib/ui/Tally.svelte';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';
	import { DURATIONS } from '#lib/ui/motion.ts';
	import { getStore } from '../../store.ts';

	interface Props {
		session: GameSession;
		/** "You won", "Draw". */
		headline: string;
		/** "by checkmate", or empty. */
		how: string;
		onrematch: () => void;
		rematchLabel?: string;
		/** As while a rematch offer waits for its answer. */
		rematchDisabled?: boolean;
		/** Called as the card starts to close. */
		onclose?: () => void;
	}

	let {
		session,
		headline,
		how,
		onrematch,
		rematchLabel = 'Rematch',
		rematchDisabled = false,
		onclose
	}: Props = $props();

	const SIDES: readonly Color[] = ['white', 'black'];
	const ROWS: readonly MoveClass[] = ['brilliant', 'great', 'best', 'mistake', 'miss', 'blunder'];

	const record: GameRecord = untrack(() => $state.snapshot(session.record) as GameRecord);
	const you = untrack(() => session.humanColor);
	const aborted = record.result?.termination === 'aborted';

	const bot = untrack(() => session.bot);
	const botColor = untrack(() => session.botColor);
	/** The bot's reaction to the result: its mood, in its face in the players' row, and its words. */
	const reaction = (() => {
		const result = record.result;
		if (!bot || !botColor || !result || aborted) return null;
		const line =
			result.winner === null
				? bot.lines.draw
				: result.winner === botColor
					? bot.lines.win
					: bot.lines.lose;
		const { mood } = nextMood(null, { botColor, result, score: null, yourMove: null, check: null });
		return { mood, line };
	})();

	/** Each side's share of the point, for a card with no figures to show. */
	const points = (color: Color): string | null => {
		const result = record.result;
		if (!result || aborted || result.termination === 'error') return null;
		return result.winner === null ? '½' : result.winner === color ? '1' : '0';
	};

	const analysis = new ReviewSession();
	/** Open from the start, so the card takes over at once from a question that ended the game. */
	let open = $state(true);
	let ratings = $state.raw<{ before: PlayerRating; after: PlayerRating } | null>(null);

	/** The review once every position has an evaluation: its figures then refine as it runs. */
	const review = $derived(analysis.evaluated ? analysis.review : null);
	const analysing = $derived(
		analysis.phase.kind === 'loading' || analysis.phase.kind === 'analysing'
	);
	const progress = $derived(
		analysis.phase.kind === 'analysing' ? analysis.phase.done / analysis.phase.total : 1
	);
	const failed = $derived(analysis.phase.kind === 'failed' || analysis.phase.kind === 'missing');
	/** Whether the card sums the game up in figures, or only in its result. */
	const figures = $derived(!aborted && !failed);

	const analyse = async () => analysis.load(await getStore(), record.id);

	onMount(() => {
		// The engines go to the review. A game against a friend stays open, since the two
		// sides may still settle its ending.
		if (!session.vsRemote) session.dispose();
		void (async () => {
			const store = await getStore();
			if (!aborted) void analyse();
			const others = ((await store?.games.list()) ?? []).filter((g) => g.id !== record.id);
			ratings = { before: playerRating(others), after: playerRating([...others, record]) };
		})();
		return () => {
			analysis.dispose();
		};
	});

	/**
	 * What the game did to the player's rating, or `first` for the game that set it. Before any
	 * rated game the rating is only the starting guess, which the player never saw.
	 */
	const change = $derived.by((): number | 'first' | null => {
		if (!ratings || ratings.after.games === ratings.before.games) return null;
		if (ratings.before.games === 0) return 'first';
		return Math.round(ratings.after.rating) - Math.round(ratings.before.rating);
	});

	function side(color: Color) {
		const p = record[color];
		const face = playerFace(p, settings.current.face);
		if (p.kind === 'bot') return { name: p.name, face, rating: p.rating };
		const after = you === color ? ratings?.after : undefined;
		return {
			name: p.name,
			face,
			rating: after && after.games > 0 ? Math.round(after.rating) : null
		};
	}

	const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

	/**
	 * When the figures arrived, as a wait before they come in: they follow the card's entrance
	 * when they arrive during it, and come in at once after it.
	 */
	const opened = performance.now();
	let arrival = $state<{ readonly lead: number; readonly burst: ReadonlySet<MoveClass> } | null>(
		null
	);
	$effect.pre(() => {
		if (!review || arrival) return;
		const counts = review.counts;
		arrival = {
			lead: Math.max(0, INTRO_MS - (performance.now() - opened)),
			// A class the game has rings out as it arrives.
			burst: new Set(ROWS.filter((c) => counts.white[c] + counts.black[c] > 0))
		};
	});

	/** Set as the card leaves, which cuts its entrance short so it leaves at once. */
	let leaving = $state(false);

	/** With reduced motion, the card's content only fades in. */
	const fadeIn: Attachment<HTMLElement> = (node) => {
		if (!untrack(() => prefersReducedMotion.current)) return;
		const fade = node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DURATIONS.base });
		return () => fade.cancel();
	};

	/** A sheet from the bottom on a phone, a dialog in the middle of a wider screen. */
	const wide = new MediaQuery('(min-width: 760px)');

	function setOpen(next: boolean) {
		open = next;
		leaving = !next;
		if (!next) onclose?.();
	}
</script>

{#snippet header()}
	<div class="head" class:leaving>
		<h2 class="title">{headline}</h2>
		{#if how}<p class="how">{how}</p>{/if}
	</div>
{/snippet}

{#snippet player(color: Color)}
	{@const p = side(color)}
	<th scope="col" class="player" class:end={color === 'black'}>
		<span class="seat">
			<span class="avatar" aria-hidden="true">
				<Avatar
					name={p.name}
					face={p.face}
					mood={color === botColor ? reaction?.mood : undefined}
					size={figures ? 40 : 56}
				/>
			</span>
			<span class="who">
				<span class="name">{p.name}</span>
				<span class="rating tabular">
					{p.rating ?? ''}
					{#if color === you && change === 'first'}
						<span class="change" aria-label="First rating">First rating</span>
					{:else if color === you && typeof change === 'number'}
						<span
							class="change"
							class:up={change > 0}
							class:down={change < 0}
							aria-label="Rating change {signed(change)}"
						>
							{signed(change)}
						</span>
					{/if}
				</span>
			</span>
		</span>
	</th>
{/snippet}

{#snippet content()}
	<div class="result" class:leaving {@attach fadeIn}>
		{#if reaction}
			<!-- The bot speaks from its seat in the players' row. -->
			<div class="said" class:end={botColor === 'black'}>
				<Bubble tail="bottom" tailAt={botColor === 'black' ? 'calc(100% - 1.8rem)' : '1rem'}>
					<span class="visually-hidden">{bot?.name} says:</span>
					{reaction.line}
				</Bubble>
			</div>
		{/if}

		<!-- The figures keep their room until every position has an evaluation, then refine. -->
		<table
			class="sheet"
			class:bare={!figures}
			aria-busy={figures && analysing}
			style:--lead="{arrival?.lead ?? 0}ms"
		>
			<thead>
				<tr>
					{@render player('white')}
					<td class="vs" aria-hidden="true">vs</td>
					{@render player('black')}
				</tr>
			</thead>
			{#if figures}
				<tbody class:pending={!review} class:arrived={arrival !== null}>
					<tr class="accuracy-row">
						{#each SIDES as color, i (color)}
							{#if i === 1}
								<th scope="row" class="accuracy-label">
									Accuracy
									<span class="progress" class:done={!analysing} aria-hidden="true">
										<span style:scale="{progress} 1"></span>
									</span>
								</th>
							{/if}
							<td>
								<span class="accuracy {color} tabular" aria-label="{record[color].name} accuracy">
									<Tally value={review ? review.accuracy[color] : null} digits={1} />
								</span>
							</td>
						{/each}
					</tr>
					{#each ROWS as moveClass, row (moveClass)}
						{@const zero =
							review !== null &&
							review.counts.white[moveClass] + review.counts.black[moveClass] === 0}
						<tr
							class="class-row"
							class:zero
							class:burst={arrival?.burst.has(moveClass)}
							style:--row={row}
							style:--tone={MOVE_CLASSES[moveClass].color}
						>
							{#each SIDES as color, i (color)}
								{#if i === 1}
									<th scope="row">
										<span class="label">
											<span class="badge" aria-hidden="true">
												<ClassBadge {moveClass} size={18} />
											</span>
											{MOVE_CLASSES[moveClass].label}
										</span>
									</th>
								{/if}
								<td>
									<span class="count tabular">
										<span class="figure">
											<Tally value={review ? review.counts[color][moveClass] : null} />
										</span>
									</span>
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
				<tfoot class:pending={!review} class:arrived={arrival !== null}>
					<tr>
						{#each SIDES as color, i (color)}
							{#if i === 1}<th scope="row">Game rating</th>{/if}
							<td class="performance tabular">
								<Tally value={review ? review.performance[color] : null} />
							</td>
						{/each}
					</tr>
				</tfoot>
			{:else if points('white') !== null}
				<tbody>
					<tr class="score-row">
						{#each SIDES as color, i (color)}
							{#if i === 1}<th scope="row">Score</th>{/if}
							<td>
								<span class="accuracy {color}" aria-label="{record[color].name} score">
									{points(color)}
								</span>
							</td>
						{/each}
					</tr>
				</tbody>
			{/if}
		</table>

		{#if analysis.phase.kind === 'failed'}
			<p class="unanalysed">
				Analysis failed
				<Button size="sm" variant="ghost" onclick={analyse}>Try again</Button>
			</p>
		{/if}

		<div class="actions">
			{#if !aborted}
				<Button
					variant="primary"
					size={wide.current ? 'xl' : 'lg'}
					block
					href={resolve('/review/[id]', { id: record.id })}
					icon={wide.current ? 'analysis' : undefined}
				>
					Game review
				</Button>
			{/if}
			<!-- With no game to review, playing again leads. -->
			<Button
				onclick={onrematch}
				variant={aborted ? 'primary' : 'secondary'}
				size={aborted ? (wide.current ? 'xl' : 'lg') : wide.current ? 'lg' : 'md'}
				icon={wide.current ? 'flip' : undefined}
				block
				disabled={rematchDisabled}
			>
				{rematchLabel}
			</Button>
			<Button
				href={resolve('/play')}
				size={wide.current ? 'lg' : 'md'}
				icon={wide.current ? 'pawn' : undefined}
				block
			>
				{session.bot ? 'New bot' : 'New game'}
			</Button>
		</div>
	</div>
{/snippet}

{#if wide.current}
	<!-- The board behind stays readable, with the result marked on it. -->
	<Dialog
		bind:open={() => open, setOpen}
		title={headline}
		{header}
		enter="drop"
		--scrim="var(--scrim-soft)"
	>
		{@render content()}
	</Dialog>
{:else}
	<Sheet bind:open={() => open, setOpen} title={headline} {header} --scrim="var(--scrim-soft)">
		{@render content()}
	</Sheet>
{/if}

<style>
	/* Centred on the card: the start pads as far as the close button reaches from the end. */
	.head {
		flex: 1;
		min-width: 0;
		text-align: center;
		padding-inline-start: calc(var(--space-8) + var(--space-2));
	}

	.title {
		font-size: var(--text-2xl);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-tight);
		animation: title-pop var(--dur-slow) ease var(--dur-slow) both;
	}

	.how {
		margin-top: var(--space-half);
		color: var(--text-faint);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		animation: fade var(--dur-slow) ease var(--dur-slow) both;
	}

	/* What the bot says, over its seat, which it says as the title lands. */
	.said {
		display: flex;
		margin: var(--space-1) 0 var(--space-3);
		animation: rise var(--dur-slow) var(--ease-out) calc(1.5 * var(--dur-slow)) both;
	}

	.said.end {
		justify-content: flex-end;
	}

	.sheet {
		width: 100%;
		margin-top: var(--space-3);
		border-collapse: separate;
		border-spacing: 0;
		table-layout: fixed;
	}

	.sheet th,
	.sheet td {
		padding: 0 var(--space-1);
		text-align: center;
	}

	/* The players: a face and the name beside it, the rating under the name. */
	.sheet .player {
		width: 35%;
		padding-bottom: var(--space-4);
		vertical-align: top;
		font-weight: var(--weight-regular);
		text-align: left;
	}

	/* The face at the card's edge and the name beside it, mirrored on the right. */
	.seat {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
	}

	.end .seat {
		flex-direction: row-reverse;
		text-align: right;
	}

	.avatar {
		flex: none;
		display: flex;
	}

	.who {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.end .who {
		align-items: flex-end;
	}

	.end .rating {
		justify-content: flex-end;
	}

	.name {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		line-height: var(--leading-tight);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.vs {
		color: var(--text-faint);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		vertical-align: top;
		padding-top: 0.6rem;
	}

	/* The rating, and the change beside it, or under it where the column is narrow. */
	.rating {
		display: flex;
		flex-wrap: wrap;
		column-gap: var(--space-1);
		min-height: 1.35em;
		color: var(--text-muted);
		font-size: var(--text-xs);
		line-height: var(--leading-snug);
	}

	.change {
		font-weight: var(--weight-bold);
		color: var(--text-muted);
		white-space: nowrap;
	}

	.change.up {
		color: var(--primary-text);
	}

	.change.down {
		color: var(--danger-text);
	}

	/* With no figures, the players face each other larger, over the score. */
	.bare .seat {
		flex-direction: column;
		align-items: center;
		text-align: center;
	}

	.bare .who {
		align-items: center;
	}

	.bare .rating {
		justify-content: center;
	}

	.bare .vs {
		vertical-align: middle;
		padding-top: 0;
	}

	.score-row td,
	.score-row th {
		padding-top: var(--space-2);
	}

	/* Until every position has an evaluation the rows keep their room, and only the bar shows. */
	.pending {
		visibility: hidden;
	}

	.pending .progress {
		visibility: visible;
	}

	/* While the figures can still change, the bar under their label says how far the analysis is. */
	.accuracy-label {
		position: relative;
	}

	.progress {
		position: absolute;
		left: 25%;
		right: 25%;
		bottom: 0.3rem;
		height: 3px;
		border-radius: var(--radius-full);
		background: var(--surface-3);
		overflow: hidden;
		transition: opacity var(--dur-slow) var(--ease);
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

	tbody th,
	tfoot th {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		white-space: nowrap;
	}

	.accuracy-row td,
	.accuracy-row th {
		padding-bottom: var(--space-3);
	}

	/* A figure for each side on a raised tile in that side's colour. */
	.accuracy {
		display: inline-grid;
		place-items: center;
		min-width: 5.5rem;
		height: 2.75rem;
		vertical-align: middle;
		padding: 0 var(--space-3);
		border-radius: var(--radius-lg);
		font-size: var(--text-2xl);
		font-family: var(--font-display);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-none);
		box-shadow: var(--raised-shadow);
	}

	.accuracy.white {
		background: var(--white-side);
		color: var(--black-side);
	}

	.accuracy.black {
		background: var(--black-side);
		color: var(--white-side);
	}

	/* The tallies, on a well of their own: a row for each class, its badge and name between. */
	.class-row td,
	.class-row th {
		height: 1.625rem;
		background: var(--surface-2);
		line-height: var(--leading-tight);
	}

	.accuracy-row + .class-row td,
	.accuracy-row + .class-row th {
		padding-top: var(--space-1);
	}

	.accuracy-row + .class-row td:first-child {
		border-top-left-radius: var(--radius-lg);
	}

	.accuracy-row + .class-row td:last-child {
		border-top-right-radius: var(--radius-lg);
	}

	.class-row:last-child td,
	.class-row:last-child th {
		padding-bottom: var(--space-1);
	}

	.class-row:last-child td:first-child {
		border-bottom-left-radius: var(--radius-lg);
	}

	.class-row:last-child td:last-child {
		border-bottom-right-radius: var(--radius-lg);
	}

	.class-row th {
		text-align: left;
	}

	.label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		transition: opacity var(--dur) var(--ease);
	}

	.badge {
		position: relative;
		display: flex;
	}

	.count {
		color: var(--tone);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-heavy);
		transition: opacity var(--dur) var(--ease);
	}

	/* A class the game never had fades back, its name and counts both. */
	.zero .label,
	.zero .count {
		opacity: 0.35;
	}

	/* The game ratings stand midway between the tallies' well and the actions under them. */
	.sheet tfoot th,
	.sheet tfoot td {
		padding-block: var(--space-5);
	}

	tfoot th {
		text-align: left;
	}

	.performance {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-heavy);
	}

	/*
	 * The figures come in once, in order: the accuracies pop, then each class's badge spins in a
	 * row after the last with its counts, a ring bursting from a class the game had, and the game
	 * ratings last. --lead holds them until the card's entrance is over.
	 */
	.arrived .accuracy {
		animation: pop var(--dur-slow) var(--ease-pop) var(--lead) both;
	}

	.arrived .accuracy.black {
		animation-delay: calc(var(--lead) + 60ms);
	}

	.arrived .badge {
		animation: tally 350ms cubic-bezier(0, 0, 0.4, 1) var(--at) both;
	}

	.figure {
		display: inline-block;
	}

	.arrived .figure {
		animation: slide-in var(--dur) var(--ease-out) var(--at) both;
	}

	.class-row {
		--at: calc(var(--lead) + 150ms + var(--row) * 70ms);
	}

	.arrived .burst .badge::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: 50%;
		background: var(--tone);
		opacity: 0;
		animation:
			ring-scale var(--dur) cubic-bezier(0.13, 0.1, 0.56, 0.94) calc(var(--at) + 150ms) both,
			ring-fade 500ms cubic-bezier(0.17, 0.17, 0.67, 1) calc(var(--at) + 150ms) both;
	}

	tfoot.arrived .performance {
		animation: rise var(--dur-slow) var(--ease-out) calc(var(--lead) + 600ms) both;
	}

	/* What leaves goes at once, without waiting on an entrance still under way. */
	.leaving .title,
	.leaving .how,
	.leaving .said,
	.leaving.result .arrived * {
		animation: none;
	}

	.unanalysed {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		margin-top: var(--space-3);
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	/* The review leads, the width of the card, over the other two choices side by side. */
	.actions {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
		margin-top: var(--space-4);
	}

	.sheet:not(.bare) + .actions {
		margin-top: 0;
	}

	.actions > :global(:first-child:is(:nth-last-child(3), :nth-last-child(2))) {
		grid-column: 1 / -1;
	}

	.actions > :global(:nth-child(2):last-child) {
		grid-column: 1 / -1;
	}

	/* A short phone closes the card's rows up, so all of it shows without a scroll. */
	@media (max-height: 700px) {
		.sheet {
			margin-top: var(--space-2);
		}

		.sheet .player {
			padding-bottom: var(--space-3);
		}

		.sheet tfoot th,
		.sheet tfoot td {
			padding-block: var(--space-2);
		}

		.class-row td,
		.class-row th {
			height: 1.375rem;
		}

		.accuracy-row td,
		.accuracy-row th {
			padding-bottom: var(--space-2);
		}

		.actions {
			margin-top: var(--space-3);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.title,
		.how,
		.said,
		.arrived *,
		.arrived .burst .badge::after {
			animation: none;
		}
	}

	@keyframes title-pop {
		from {
			transform: scale(0);
		}

		50% {
			transform: scale(1.2);
		}
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
	}

	@keyframes slide-in {
		from {
			opacity: 0;
			translate: -0.5em 0;
		}
	}

	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 0.375rem;
		}
	}

	@keyframes pop {
		from {
			opacity: 0;
			scale: 0.6;
		}
	}

	@keyframes tally {
		from {
			transform: scale(0) rotate(-60deg);
		}

		60% {
			transform: scale(1.4) rotate(0);
		}
	}

	@keyframes ring-scale {
		from {
			scale: 0;
		}

		to {
			scale: 1.6;
		}
	}

	@keyframes ring-fade {
		from {
			opacity: 0.35;
		}

		to {
			opacity: 0;
		}
	}
</style>
