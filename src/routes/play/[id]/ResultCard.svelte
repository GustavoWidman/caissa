<script lang="ts">
	import { onMount, untrack } from 'svelte';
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
	import Button from '#lib/ui/Button.svelte';
	import ClassBadge from '#lib/ui/ClassBadge.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { MOVE_CLASSES } from '#lib/ui/classes.ts';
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
	}

	let {
		session,
		headline,
		how,
		onrematch,
		rematchLabel = 'Rematch',
		rematchDisabled = false
	}: Props = $props();

	const OPEN_DELAY_MS = 700;
	const MIN_PLIES = 4;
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
	let open = $state(false);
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
		const timer = setTimeout(() => (open = true), OPEN_DELAY_MS);
		void (async () => {
			const store = await getStore();
			if (summarised) void analysis.load(store, record.id);
			const others = ((await store?.games.list()) ?? []).filter((g) => g.id !== record.id);
			ratings = { before: playerRating(others), after: playerRating([...others, record]) };
		})();
		return () => {
			clearTimeout(timer);
			analysis.dispose();
		};
	});

	const change = $derived.by(() => {
		if (!ratings || ratings.after.games === ratings.before.games) return null;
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

	function onkeydown(event: KeyboardEvent) {
		if (open && event.key === 'Escape') open = false;
	}
</script>

<svelte:window {onkeydown} />

{#if open}
	<div class="scrim" role="presentation" onclick={() => (open = false)}></div>
	<div class="result" role="dialog" aria-modal="false" aria-labelledby="result-title">
		<div class="close">
			<IconButton icon="close" label="Close" onclick={() => (open = false)} />
		</div>
		<div class="body">
			<header class:reacting={reaction}>
				{#if reaction}<Face spec={reaction.face} mood={reaction.mood} size={72} />{/if}
				<div class="title">
					<h2 id="result-title">{headline}</h2>
					{#if how}<p class="how">{how}</p>{/if}
				</div>
			</header>
			{#if reaction}
				<p class="said">
					<span class="visually-hidden">{bot?.name} says:</span>
					{reaction.line}
				</p>
			{/if}

			<table class="sheet" aria-busy={summarised && analysing}>
				<thead>
					<tr>
						{#each SIDES as color, i (color)}
							{@const p = side(color)}
							{#if i === 1}<td class="vs" aria-hidden="true">vs</td>{/if}
							<th scope="col" class="player">
								<Avatar name={p.name} face={p.face} size={48} />
								<span class="name">{p.name}</span>
								<span class="rating tabular">
									{p.rating ?? ''}
									{#if color === you && change !== null}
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
					<tbody>
						<tr class="accuracy-row">
							{#each SIDES as color, i (color)}
								{#if i === 1}<th scope="row">Accuracy</th>{/if}
								<td>
									<span class="accuracy {color} tabular" aria-label="{record[color].name} accuracy">
										{#if review}<span class="settle">
												{review.accuracy[color].toFixed(1)}
											</span>{:else}<span class="skeleton"></span>{/if}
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
													<ClassBadge {moveClass} size={18} />
												</span>
												{MOVE_CLASSES[moveClass].label}
											</span>
										</th>
									{/if}
									<td class="count tabular" style:color={MOVE_CLASSES[moveClass].color}>
										{#if review}<span class="settle">
												{review.counts[color][moveClass]}
											</span>{:else}<span class="skeleton small"></span>{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr>
							{#each SIDES as color, i (color)}
								{#if i === 1}<th scope="row">Game rating</th>{/if}
								<td class="performance tabular">
									{#if review}<span class="settle">{review.performance[color]}</span>{:else}<span
											class="skeleton small"
										></span>{/if}
								</td>
							{/each}
						</tr>
					</tfoot>
				{/if}
			</table>
			{#if summarised}
				<!-- Kept once the analysis is done, so the card keeps its height. -->
				<div class="progress" class:done={!analysing} aria-hidden="true">
					<span style:width="{Math.round(100 * progress)}%"></span>
				</div>
			{/if}

			<div class="actions">
				{#if !aborted}
					<Button
						variant="primary"
						size="lg"
						block
						href={resolve('/review/[id]', { id: record.id })}
						icon="analysis"
					>
						Game review
					</Button>
				{/if}
				<div class="more">
					<Button onclick={onrematch} icon="flip" block disabled={rematchDisabled}>
						{rematchLabel}
					</Button>
					<Button href={resolve('/play')} icon="pawn" block>
						{session.bot ? 'New bot' : 'New game'}
					</Button>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: var(--z-modal);
		background: var(--scrim);
		animation: fade var(--dur) var(--ease) both;
	}

	.result {
		position: fixed;
		z-index: 91;
		display: flex;
		flex-direction: column;
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow-3);
		inset: auto 0 0 0;
		max-height: min(0.92 * var(--app-height), 100%);
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		animation: rise var(--dur-slow) var(--ease) both;
	}

	.body {
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--space-5) var(--space-4) calc(var(--space-4) + var(--safe-bottom));
		padding-inline: max(var(--space-4), env(safe-area-inset-left, 0px))
			max(var(--space-4), env(safe-area-inset-right, 0px));
	}

	.close {
		position: absolute;
		top: var(--space-2);
		right: var(--space-2);
		z-index: var(--z-raised);
	}

	header {
		text-align: center;
		padding-inline: var(--space-8);
	}

	header.reacting {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		padding-inline: 0 var(--space-8);
		text-align: left;
	}

	.said {
		position: relative;
		width: fit-content;
		max-width: 100%;
		margin-top: var(--space-3);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-lg);
		background: var(--surface-2);
		font-weight: var(--weight-medium);
	}

	/* The tail points up at the face. */
	.said::before {
		content: '';
		position: absolute;
		top: -6px;
		left: 1.75rem;
		width: 0.625rem;
		height: 0.625rem;
		background: var(--surface-2);
		border: 1px solid var(--border-strong);
		border-right: 0;
		border-bottom: 0;
		rotate: 45deg;
	}

	h2 {
		font-size: var(--text-2xl);
		font-weight: 750;
		line-height: 1.15;
	}

	.how {
		margin-top: var(--space-1);
		color: var(--text-muted);
	}

	.sheet {
		width: 100%;
		margin-top: var(--space-4);
		border-collapse: collapse;
		table-layout: fixed;
	}

	.sheet th,
	.sheet td {
		padding: 0.3rem var(--space-1);
		text-align: center;
	}

	.player {
		width: 32%;
		vertical-align: top;
		font-weight: var(--weight-regular);
	}

	.player :global(:is(.avatar, .face)) {
		margin-inline: auto;
	}

	.vs {
		color: var(--text-faint);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
		vertical-align: middle;
		padding-bottom: var(--space-6);
	}

	.name {
		display: block;
		margin-top: var(--space-2);
		font-weight: 650;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rating {
		display: block;
		min-height: 1.45em;
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.change {
		margin-left: var(--space-1);
		font-weight: var(--weight-bold);
		color: var(--text-muted);
	}

	.change.up {
		color: var(--primary);
	}

	.change.down {
		color: var(--danger);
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
		padding-block: var(--space-3) var(--space-2);
	}

	.accuracy {
		display: inline-grid;
		place-items: center;
		min-width: 5.5rem;
		height: 2.75rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		font-size: var(--text-2xl);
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
		font-size: var(--text-lg);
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
		padding-top: var(--space-3);
	}

	tfoot th {
		text-align: left;
	}

	.performance {
		font-size: var(--text-lg);
		font-weight: var(--weight-heavy);
	}

	.settle {
		display: inline-block;
		animation: settle var(--dur-slow) var(--ease) both;
	}

	.skeleton {
		display: inline-block;
		width: 3rem;
		height: 1rem;
		border-radius: var(--radius-sm);
		background: var(--surface-3);
		vertical-align: middle;
		animation: breathe 1.4s var(--ease) infinite alternate;
	}

	.accuracy.black .skeleton {
		background: color-mix(in srgb, var(--white-side) 18%, transparent);
	}

	.accuracy.white .skeleton {
		background: color-mix(in srgb, var(--black-side) 14%, transparent);
	}

	.skeleton.small {
		width: 1.25rem;
		height: 0.875rem;
	}

	.progress {
		height: 2px;
		margin-top: var(--space-2);
		border-radius: 1px;
		background: var(--surface-3);
		overflow: hidden;
	}

	.progress.done {
		opacity: 0;
		transition: opacity var(--dur) var(--ease);
	}

	.progress span {
		display: block;
		height: 100%;
		background: var(--primary);
		transition: width var(--dur) var(--ease);
	}

	.actions {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		margin-top: var(--space-4);
	}

	.more {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}

	@media (max-height: 700px) {
		.body {
			padding-top: var(--space-4);
		}

		h2 {
			font-size: var(--text-xl);
		}

		.sheet {
			margin-top: var(--space-2);
		}

		.sheet th,
		.sheet td {
			padding-block: 0.15rem;
		}

		.accuracy-row td,
		.accuracy-row th {
			padding-block: var(--space-2) var(--space-1);
		}

		.actions {
			margin-top: var(--space-3);
		}
	}

	@media (min-width: 760px) {
		.result {
			inset: 50% auto auto 50%;
			translate: -50% -50%;
			width: min(25rem, calc(100vw - 2rem));
			max-height: calc(var(--app-height) - 2rem);
			border-radius: var(--radius-lg);
			animation-name: pop;
		}

		.body {
			padding: var(--space-6) var(--space-5) var(--space-5);
		}
	}

	@keyframes fade {
		from {
			opacity: 0;
		}
	}

	@keyframes rise {
		from {
			translate: 0 100%;
		}
	}

	@keyframes pop {
		from {
			opacity: 0;
			scale: 0.96;
		}
	}

	@keyframes breathe {
		to {
			opacity: 0.45;
		}
	}

	@keyframes settle {
		from {
			opacity: 0;
			translate: 0 0.25em;
		}
	}
</style>
