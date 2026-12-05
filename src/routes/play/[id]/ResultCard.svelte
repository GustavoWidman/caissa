<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { fade } from 'svelte/transition';
	import { resolve } from '$app/paths';
	import { ReviewSession } from '#lib/analysis/session.svelte.ts';
	import type { Color } from '#lib/chess/types.ts';
	import Face from '#lib/faces/Face.svelte';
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
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';
	import { duration, easeIn } from '#lib/ui/motion.ts';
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

	/** The fewest plies, ten moves each, whose accuracy and game rating say anything. */
	const MIN_PLIES = 20;
	const SIDES: readonly Color[] = ['white', 'black'];
	const ROWS: readonly MoveClass[] = ['brilliant', 'great', 'best', 'mistake', 'miss', 'blunder'];

	const record: GameRecord = untrack(() => $state.snapshot(session.record) as GameRecord);
	const you = untrack(() => session.humanColor);
	const aborted = record.result?.termination === 'aborted';
	const summarised = !aborted && record.moves.length >= MIN_PLIES;

	const bot = untrack(() => session.bot);
	const botColor = untrack(() => session.botColor);
	/** The bot's reaction to the result, in its face and in its own words. */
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
		return { face: playerFace(record[botColor], settings.current.face)!, mood, line };
	})();

	const analysis = new ReviewSession();
	/** Open from the start, so the card takes over at once from a question that ended the game. */
	let open = $state(true);
	let ratings = $state.raw<{ before: PlayerRating; after: PlayerRating } | null>(null);

	/** The review once its analysis is done: its figures show only when they are final. */
	const review = $derived(analysis.phase.kind === 'ready' ? analysis.review : null);
	const analysing = $derived(
		analysis.phase.kind === 'loading' || analysis.phase.kind === 'analysing'
	);
	const progress = $derived(
		analysis.phase.kind === 'analysing' ? analysis.phase.done / analysis.phase.total : 1
	);
	const failed = $derived(analysis.phase.kind === 'failed' || analysis.phase.kind === 'missing');

	onMount(() => {
		// The engines go to the review. A game against a friend stays open, since the two
		// sides may still settle its ending.
		if (!session.vsRemote) session.dispose();
		void (async () => {
			const store = await getStore();
			if (summarised) void analysis.load(store, record.id);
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

	/** A sheet from the bottom on a phone, a dialog in the middle of a wider screen. */
	const wide = new MediaQuery('(min-width: 760px)');
	const Shell = $derived(wide.current ? Dialog : Sheet);
</script>

<Shell
	bind:open={
		() => open,
		(next) => {
			open = next;
			if (!next) onclose?.();
		}
	}
	title={headline}
>
	{#snippet header()}
		<div class="head">
			<h2>{headline}</h2>
			{#if how}<p class="how">{how}</p>{/if}
		</div>
	{/snippet}
	<div class="result">
		{#if reaction}
			<div class="said">
				<span class="face"><Face spec={reaction.face} mood={reaction.mood} size={56} /></span>
				<Bubble tail="start" fill="surface-2">
					<span class="visually-hidden">{bot?.name} says:</span>
					{reaction.line}
				</Bubble>
			</div>
		{/if}

		<!-- The figures keep their room while the analysis runs, and show once, final. -->
		<div class="figures">
			<table class="sheet" aria-busy={summarised && analysing}>
				<thead>
					<tr>
						{#each SIDES as color, i (color)}
							{@const p = side(color)}
							{#if i === 1}<td class="vs" aria-hidden="true">vs</td>{/if}
							<th scope="col" class="player">
								<span class="who">
									<span class="avatar" aria-hidden="true">
										<Avatar name={p.name} face={p.face} size={24} />
									</span>
									<span class="name">{p.name}</span>
								</span>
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
							</th>
						{/each}
					</tr>
				</thead>
				{#if summarised && !failed}
					<tbody class:pending={!review}>
						<tr class="accuracy-row">
							{#each SIDES as color, i (color)}
								{#if i === 1}<th scope="row">Accuracy</th>{/if}
								<td>
									<span class="accuracy {color} tabular" aria-label="{record[color].name} accuracy">
										{#if review}<span class="settle">
												{review.accuracy[color].toFixed(1)}
											</span>{/if}
									</span>
								</td>
							{/each}
						</tr>
						{#each ROWS as moveClass (moveClass)}
							{@const zero =
								review !== null &&
								review.counts.white[moveClass] + review.counts.black[moveClass] === 0}
							<tr class="class-row" class:zero>
								{#each SIDES as color, i (color)}
									{#if i === 1}
										<th scope="row">
											<span class="label">
												<span class="badge" aria-hidden="true">
													<ClassBadge {moveClass} size={16} />
												</span>
												{MOVE_CLASSES[moveClass].label}
											</span>
										</th>
									{/if}
									<td class="count tabular" style:color={MOVE_CLASSES[moveClass].color}>
										{#if review}<span class="settle">
												{review.counts[color][moveClass]}
											</span>{:else}&nbsp;{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
					<tfoot class:pending={!review}>
						<tr>
							{#each SIDES as color, i (color)}
								{#if i === 1}<th scope="row">Game rating</th>{/if}
								<td class="performance tabular">
									{#if review}<span class="settle">
											{review.performance[color]}
										</span>{:else}&nbsp;{/if}
								</td>
							{/each}
						</tr>
					</tfoot>
				{/if}
			</table>
			{#if summarised && !failed && !review}
				<div class="analysing" out:fade={{ duration: duration('fast'), easing: easeIn }}>
					<span>Analysing the game</span>
					<span class="progress" aria-hidden="true">
						<span style:scale="{progress} 1"></span>
					</span>
				</div>
			{/if}
		</div>
		{#if !summarised && !aborted}
			<p class="short">Too short to measure its accuracy.</p>
		{/if}

		<div class="actions">
			{#if !aborted}
				<Button
					variant="primary"
					size="lg"
					block
					href={resolve('/review/[id]', { id: record.id })}
					icon={wide.current ? 'analysis' : undefined}
				>
					Game review
				</Button>
			{/if}
			<Button
				onclick={onrematch}
				icon={wide.current ? 'flip' : undefined}
				block
				disabled={rematchDisabled}
			>
				{rematchLabel}
			</Button>
			<Button href={resolve('/play')} icon={wide.current ? 'pawn' : undefined} block>
				{session.bot ? 'New bot' : 'New game'}
			</Button>
		</div>
	</div>
</Shell>

<style>
	/* Centred on the card: the start pads as far as the close button reaches from the end. */
	.head {
		flex: 1;
		min-width: 0;
		text-align: center;
		padding-inline-start: calc(var(--space-8) + var(--space-2));
	}

	/* The bot's face, and what it says beside it. */
	.said {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		margin-top: var(--space-1);
	}

	.face {
		flex: none;
		display: flex;
	}

	h2 {
		font-size: var(--text-2xl);
		font-weight: var(--weight-bold);
		line-height: var(--leading-tight);
	}

	.how {
		margin-top: var(--space-1);
		color: var(--text-muted);
	}

	.figures {
		--players: 3rem;
		position: relative;
	}

	.sheet {
		width: 100%;
		margin-top: var(--space-3);
		border-collapse: collapse;
		table-layout: fixed;
	}

	.sheet th,
	.sheet td {
		padding: 0.125rem var(--space-1);
		text-align: center;
	}

	.player {
		width: 32%;
		height: var(--players);
		vertical-align: top;
		font-weight: var(--weight-regular);
	}

	.vs {
		color: var(--text-faint);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		vertical-align: middle;
	}

	/* The player's face before the name, centred over the column. */
	.who {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-width: 0;
	}

	.avatar {
		flex: none;
		display: flex;
	}

	.name {
		min-width: 0;
		font-weight: var(--weight-medium);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* The rating, and the change beside it, or under it whole where the column is narrow. */
	.rating {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		column-gap: var(--space-1);
		min-height: 1.45em;
		margin-top: 2px;
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.change {
		font-weight: var(--weight-bold);
		color: var(--text-muted);
		white-space: nowrap;
	}

	.change.up {
		color: var(--primary);
	}

	.change.down {
		color: var(--danger);
	}

	/* Until the analysis is done its rows keep their room, and one line stands over them. */
	.pending {
		visibility: hidden;
	}

	.analysing {
		position: absolute;
		inset: calc(var(--players) + var(--space-3)) 0 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-3);
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.progress {
		width: 50%;
		height: 2px;
		border-radius: 1px;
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

	tbody th,
	tfoot th {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		white-space: nowrap;
	}

	.accuracy-row td,
	.accuracy-row th {
		padding-block: var(--space-1) var(--space-2);
	}

	.accuracy {
		display: inline-grid;
		place-items: center;
		min-width: 5rem;
		height: 2.5rem;
		vertical-align: middle;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: var(--text-xl);
		font-weight: var(--weight-heavy);
	}

	.accuracy.white {
		background: var(--white-side);
		color: var(--black-side);
	}

	.accuracy.black {
		background: var(--black-side);
		color: var(--white-side);
	}

	.label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}

	.badge {
		display: flex;
	}

	.class-row th {
		text-align: left;
	}

	.class-row .label {
		display: flex;
	}

	.count {
		font-weight: var(--weight-heavy);
	}

	.class-row {
		transition: opacity var(--dur) var(--ease);
	}

	.class-row.zero {
		opacity: 0.35;
	}

	tfoot th,
	tfoot td {
		border-top: 1px solid var(--border);
		padding-top: var(--space-2);
	}

	tfoot th {
		text-align: left;
	}

	.performance {
		font-weight: var(--weight-heavy);
	}

	.settle {
		display: inline-block;
		animation: settle var(--dur-slow) var(--ease) both;
	}

	.short {
		margin-top: var(--space-3);
		color: var(--text-muted);
		font-size: var(--text-sm);
		text-align: center;
	}

	/* The review leads, the width of the card, over the other two choices side by side. */
	.actions {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
		margin-top: var(--space-4);
	}

	.actions > :global(:first-child:nth-last-child(3)) {
		grid-column: 1 / -1;
	}

	@media (max-height: 700px) {
		h2 {
			font-size: var(--text-xl);
		}

		.sheet {
			margin-top: var(--space-2);
		}

		.actions {
			margin-top: var(--space-3);
		}
	}

	@keyframes settle {
		from {
			opacity: 0;
			translate: 0 0.25em;
		}
	}
</style>
