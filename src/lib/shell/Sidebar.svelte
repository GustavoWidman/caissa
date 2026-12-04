<script lang="ts" module>
	import type { Color, Fen, SquareName } from '#lib/chess/types.ts';
	import type { FaceSpec } from '#lib/faces/render.ts';
	import type { IconName } from '#lib/ui/icons.ts';

	export interface NavItem {
		readonly href: string;
		readonly label: string;
		/** The label on the narrow rail, when the full one is too long for it. */
		readonly short?: string;
		readonly icon: IconName;
		readonly current: boolean;
		/** A count beside the label, such as the number of games. */
		readonly count?: number | null;
	}

	/** The unfinished game the sidebar offers to continue. */
	export interface OpenGame {
		readonly href: string;
		readonly name: string;
		readonly face: FaceSpec | null;
		readonly yourMove: boolean;
		readonly fen: Fen;
		readonly orientation: Color;
		readonly lastMove: readonly [SquareName, SquareName] | null;
		readonly moves: number;
	}

	export interface You {
		readonly name: string;
		readonly face: FaceSpec;
		/** Null before the first rated game. */
		readonly rating: number | null;
	}
</script>

<script lang="ts">
	import Board from '#lib/board/Board.svelte';
	import Face from '#lib/faces/Face.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Logo from '#lib/ui/Logo.svelte';
	import { sparkline, type Rematch, type Trend } from './summary.ts';

	interface Props {
		/** `full` is the wide sidebar; `rail` keeps icons with labels. */
		variant: 'full' | 'rail';
		home: string;
		newGame: string;
		settings: string;
		nav: readonly NavItem[];
		open: OpenGame | null;
		trend: Trend | null;
		rematches: readonly Rematch[];
		onrematch: (rematch: Rematch) => void;
		you: You;
		/** Whether the app is stored for use offline. */
		offline: boolean;
		dark: boolean;
		ontheme: () => void;
		/** Shown on the wide sidebar to narrow it, and on the rail to widen it again. */
		ontoggle: () => void;
	}

	let {
		variant,
		home,
		newGame,
		settings,
		nav,
		open,
		trend,
		rematches,
		onrematch,
		you,
		offline,
		dark,
		ontheme,
		ontoggle
	}: Props = $props();

	const SPARK_W = 200;
	const SPARK_H = 36;
	const spark = $derived(trend ? sparkline(trend.points, SPARK_W, SPARK_H) : null);
	const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
	const RESULT: Readonly<Record<Rematch['outcome'], string>> = {
		won: 'you won',
		lost: 'you lost',
		draw: 'drawn'
	};
</script>

{#if variant === 'full'}
	<nav class="full" aria-label="Main">
		<div class="brand">
			<a href={home} aria-label="caissa home"><Logo size={28} /></a>
			{#if offline}<span class="ready">Offline ready</span>{/if}
		</div>

		<Button variant="primary" href={newGame} icon="plus" block>New game</Button>

		<ul class="links">
			{#each nav as item (item.href)}
				<li>
					<a class="link" href={item.href} aria-current={item.current ? 'page' : undefined}>
						<Icon name={item.icon} />
						<span class="label">{item.label}</span>
						{#if item.count != null}<span class="count tabular">{item.count}</span>{/if}
					</a>
				</li>
			{/each}
		</ul>

		{#if open}
			<section aria-labelledby="sidebar-continue">
				<h2 id="sidebar-continue" class="heading">Continue</h2>
				<a class="continue" href={open.href}>
					<span class="mini-board" aria-hidden="true">
						<Board
							fen={open.fen}
							orientation={open.orientation}
							movable={null}
							lastMove={open.lastMove}
							coordinates={false}
						/>
					</span>
					<span class="continue-text">
						<span class="continue-name">{open.name}</span>
						<span class="meta">{open.yourMove ? 'Your move' : 'Their move'}</span>
					</span>
					{#if open.face}<Face spec={open.face} size={28} />{/if}
				</a>
			</section>
		{/if}

		{#if trend}
			<section aria-labelledby="sidebar-rating">
				<h2 id="sidebar-rating" class="heading">Rating</h2>
				<div class="rating">
					<p>
						<span class="rating-value tabular">{Math.round(trend.rating)}</span>
						{#if trend.change !== null}
							<span
								class="change tabular"
								class:up={trend.change > 0}
								class:down={trend.change < 0}
							>
								{signed(trend.change)} this week
							</span>
						{:else if trend.games === 0}
							<span class="meta">No rated games yet</span>
						{/if}
					</p>
					{#if spark}
						<svg
							class="spark"
							viewBox="-3 -3 {SPARK_W + 6} {SPARK_H + 6}"
							preserveAspectRatio="none"
							aria-hidden="true"
						>
							<path class="area" d={spark.area} />
							<path class="line" d={spark.line} />
							<circle class="end" cx={spark.end[0]} cy={spark.end[1]} r="3" />
						</svg>
					{/if}
				</div>
			</section>
		{/if}

		{#if rematches.length}
			<section aria-labelledby="sidebar-rematch">
				<h2 id="sidebar-rematch" class="heading">Rematch</h2>
				<ul class="rematches">
					{#each rematches as rematch (rematch.botId)}
						<li>
							<button
								type="button"
								class="rematch"
								title="Rematch {rematch.name}"
								aria-label="Rematch {rematch.name}, last game {RESULT[rematch.outcome]}"
								onclick={() => onrematch(rematch)}
							>
								<Face spec={rematch.face} size={36} />
								<span class="dot {rematch.outcome}" aria-hidden="true"></span>
							</button>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<footer class="foot">
			<a class="me" href={settings} title="Your face and name">
				<Face spec={you.face} size={32} />
				<span class="me-text">
					<span class="me-name">{you.name}</span>
					{#if you.rating !== null}<span class="meta tabular">{you.rating}</span>{/if}
				</span>
			</a>
			<IconButton
				icon={dark ? 'sun' : 'moon'}
				label={dark ? 'Light theme' : 'Dark theme'}
				size="sm"
				onclick={ontheme}
			/>
			<a class="icon-link" href={settings} aria-label="Settings" title="Settings">
				<Icon name="settings" size={18} />
			</a>
			<IconButton icon="collapse" label="Narrow the sidebar" size="sm" onclick={ontoggle} />
		</footer>
	</nav>
{:else}
	<nav class="rail" aria-label="Main">
		<a class="rail-brand" href={home} aria-label="caissa home">
			<Logo size={32} wordmark={false} />
		</a>
		<a class="new" href={newGame} aria-label="New game" title="New game">
			<Icon name="plus" size={22} />
		</a>
		<ul class="rail-links">
			{#each nav as item (item.href)}
				<li>
					<a class="rail-link" href={item.href} aria-current={item.current ? 'page' : undefined}>
						<Icon name={item.icon} size={22} />
						<span>{item.short ?? item.label}</span>
					</a>
				</li>
			{/each}
		</ul>
		{#if open}
			<a
				class="rail-open"
				href={open.href}
				title="Continue against {open.name}"
				aria-label="Continue against {open.name}{open.yourMove ? ', your move' : ''}"
			>
				<span class="rail-face">
					{#if open.face}<Face spec={open.face} size={40} />{:else}<Icon name="pawn" />{/if}
					{#if open.yourMove}<span class="turn" aria-hidden="true"></span>{/if}
				</span>
				<span>{open.name}</span>
			</a>
		{/if}
		<div class="rail-foot">
			<button
				type="button"
				class="widen"
				aria-label="Widen the sidebar"
				title="Widen the sidebar"
				onclick={ontoggle}
			>
				<Icon name="expand" size={20} />
			</button>
			{#if you.rating !== null}<span class="rail-rating tabular">{you.rating}</span>{/if}
			<a href={settings} aria-label="{you.name}: face and settings" title="Settings">
				<Face spec={you.face} size={36} />
			</a>
		</div>
	</nav>
{/if}

<style>
	nav {
		position: sticky;
		top: 0;
		height: var(--app-height);
		display: flex;
		flex-direction: column;
		background: var(--surface);
		border-right: 1px solid var(--border);
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.full {
		gap: var(--space-3);
		padding: var(--space-4) var(--space-3);
		overflow-y: auto;
		scrollbar-width: thin;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-1) var(--space-1) var(--space-2);
	}

	.brand a {
		text-decoration: none;
	}

	.ready {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		color: light-dark(var(--primary-edge), var(--primary));
		font-size: var(--text-xs);
		font-weight: var(--weight-medium);
		white-space: nowrap;
	}

	.ready::before {
		content: '';
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: currentColor;
	}

	.links {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.link {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		height: 2.25rem;
		padding: 0 var(--space-3);
		border-radius: var(--radius-md);
		color: var(--text-muted);
		font-weight: var(--weight-medium);
		text-decoration: none;
		transition:
			background-color var(--dur-fast) var(--ease),
			color var(--dur-fast) var(--ease);
	}

	.link[aria-current='page'] {
		background: var(--surface-3);
		color: var(--text);
	}

	.link[aria-current='page'] :global(.icon) {
		color: var(--primary);
	}

	.label {
		flex: 1;
	}

	.count {
		color: var(--text-faint);
		font-size: var(--text-xs);
	}

	section {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.heading {
		padding: var(--space-1) var(--space-3) 0;
		color: var(--text-faint);
		font-size: 0.6875rem;
		font-weight: var(--weight-bold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.continue {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2);
		border-radius: var(--radius-md);
		background: var(--surface-2);
		text-decoration: none;
		transition: background-color var(--dur-fast) var(--ease);
	}

	.mini-board {
		flex: none;
		width: 3.25rem;
		--board-radius: 3px;
		pointer-events: none;
	}

	.continue-text,
	.me-text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		line-height: 1.25;
	}

	.continue-name,
	.me-name {
		font-weight: 650;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.meta {
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.rating {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: 0 var(--space-3);
	}

	.rating p {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
	}

	.rating-value {
		font-size: var(--text-xl);
		font-weight: 750;
	}

	.change {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.change.up {
		color: light-dark(var(--primary-edge), var(--primary));
	}

	.change.down {
		color: var(--danger);
	}

	.spark {
		width: 100%;
		height: 2.25rem;
	}

	.spark .line {
		fill: none;
		stroke: var(--primary);
		stroke-width: 2;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}

	.spark .area {
		fill: var(--primary-soft);
	}

	.spark .end {
		fill: var(--primary);
	}

	.rematches {
		display: flex;
		gap: var(--space-2);
		padding: 0 var(--space-3);
	}

	.rematch {
		position: relative;
		display: block;
		padding: 0;
		border: 0;
		border-radius: var(--radius-md);
		background: none;
	}

	.dot {
		position: absolute;
		right: -3px;
		bottom: -3px;
		width: 12px;
		height: 12px;
		border: 2px solid var(--surface);
		border-radius: 50%;
	}

	.dot.won {
		background: var(--primary);
	}

	.dot.lost {
		background: var(--danger);
	}

	.dot.draw {
		background: var(--text-faint);
	}

	.foot {
		margin-top: auto;
		display: flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-3) var(--space-1) 0;
		border-top: 1px solid var(--border);
	}

	.me {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		text-decoration: none;
	}

	.icon-link {
		display: inline-grid;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		border-radius: var(--radius-md);
		color: var(--text-muted);
	}

	.rail {
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-4) 0;
	}

	.rail-brand {
		display: flex;
		text-decoration: none;
	}

	.new {
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		border-radius: var(--radius-lg);
		background: var(--primary);
		color: var(--on-primary);
		box-shadow: inset 0 -3px 0 var(--primary-edge);
		transition: background-color var(--dur-fast) var(--ease);
	}

	.rail-links {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.rail-link,
	.rail-open {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 3px;
		width: 4rem;
		padding: var(--space-2) 0;
		border-radius: var(--radius-md);
		color: var(--text-muted);
		font-size: 0.6875rem;
		font-weight: var(--weight-medium);
		text-decoration: none;
		transition:
			background-color var(--dur-fast) var(--ease),
			color var(--dur-fast) var(--ease);
	}

	.rail-link[aria-current='page'] {
		background: var(--surface-3);
		color: var(--text);
	}

	.rail-link[aria-current='page'] :global(.icon) {
		color: var(--primary);
	}

	.rail-open span:last-child {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rail-face {
		position: relative;
		display: block;
	}

	.turn {
		position: absolute;
		top: -3px;
		right: -3px;
		width: 12px;
		height: 12px;
		border: 2px solid var(--surface);
		border-radius: 50%;
		background: var(--primary);
	}

	.rail-foot {
		margin-top: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-2);
	}

	.rail-foot a {
		display: block;
		border-radius: var(--radius-md);
	}

	.rail-rating {
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
	}

	.widen {
		display: none;
		place-items: center;
		width: 2.5rem;
		height: 2.5rem;
		padding: 0;
		border: 0;
		border-radius: var(--radius-md);
		background: none;
		color: var(--text-muted);
	}

	/* Widening only helps where the wide sidebar fits. */
	@media (min-width: 1200px) {
		.widen {
			display: grid;
		}
	}

	@media (hover: hover) {
		.link:hover,
		.rail-link:hover,
		.rail-open:hover,
		.continue:hover,
		.icon-link:hover,
		.widen:hover {
			background: var(--surface-3);
			color: var(--text);
		}

		.new:hover {
			background: var(--primary-hover);
		}
	}
</style>
