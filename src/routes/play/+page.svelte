<script lang="ts">
	import { tick } from 'svelte';
	import { fly, scale } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { pieceUrl } from '#lib/board/themes.ts';
	import { faceOf } from '#lib/bots/faces.ts';
	import { BOTS, bandOf, botById, type BotId } from '#lib/bots/roster.ts';
	import type { Color } from '#lib/chess/types.ts';
	import {
		ASSIST_LABELS,
		PRESETS,
		TIME_CONTROLS,
		isUnaided,
		newGame,
		presetOf
	} from '#lib/game/setup.ts';
	import { ASSIST_KEYS, type Assists } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Bubble from '#lib/ui/Bubble.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Chip from '#lib/ui/Chip.svelte';
	import Choices from '#lib/ui/Choices.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import PushedPage from '#lib/ui/PushedPage.svelte';
	import Section from '#lib/ui/Section.svelte';
	import Swap from '#lib/ui/Swap.svelte';
	import { duration, easeIn, easeOut, glide, leave } from '#lib/ui/motion.ts';
	import Toggle from '#lib/ui/Toggle.svelte';
	import { lastChoice, launch, rememberChoice, type SetupChoice } from './handoff.ts';

	const FRIEND = 'friend';
	type Opponent = BotId | typeof FRIEND;

	const parseOpponent = (raw: string | null | undefined): Opponent | null =>
		raw === FRIEND ? FRIEND : (botById(raw ?? '')?.id ?? null);

	const last = lastChoice();
	const remembered: Opponent =
		(last.bot === null ? FRIEND : parseOpponent(last.bot)) ?? BOTS[0]!.id;

	/** `?opponent=<bot id>` or `?opponent=friend` picks the opponent, `&step=options` opens the options on a phone. */
	const opponent = $derived(parseOpponent(page.url.searchParams.get('opponent')) ?? remembered);
	const step = $derived(page.url.searchParams.get('step') === 'options' ? 'options' : 'opponent');

	let color = $state<SetupChoice['color']>(last.color ?? 'white');
	let time = $state(TIME_CONTROLS.some((t) => t.id === last.time) ? last.time! : 'none');
	let assists = $state<Assists>(settings.current.assists);
	let custom = $state(presetOf(settings.current.assists) === null);
	let starting = $state(false);
	/** Whether this page pushed the options step, so going back can pop it. */
	let pushed = false;
	let optionsPanel: HTMLElement;

	const bot = $derived(opponent === FRIEND ? null : (botById(opponent) ?? null));
	const preset = $derived(custom ? 'custom' : (presetOf(assists) ?? 'custom'));
	const rated = $derived(bot !== null && isUnaided(assists));

	const BOT_CHOICES: readonly {
		value: Opponent;
		label: string;
		group: string;
		groupNote: string;
	}[] = BOTS.map((b) => ({
		value: b.id,
		label: `${b.name} ${b.rating}`,
		group: bandOf(b).name,
		groupNote: bandOf(b).label
	}));

	const COLORS = [
		{ value: 'white', label: 'White' },
		{ value: 'random', label: 'Random' },
		{ value: 'black', label: 'Black' }
	] as const;

	const TIMES = TIME_CONTROLS.map((t) => ({ value: t.id, label: t.label }));

	const PRESET_OPTIONS = [
		{ value: 'challenge', label: 'Challenge' },
		{ value: 'friendly', label: 'Friendly' },
		{ value: 'custom', label: 'Custom' }
	] as const;

	function setupUrl(who: Opponent, at: 'opponent' | 'options'): string {
		const query = new URLSearchParams({ opponent: who });
		if (at === 'options') query.set('step', 'options');
		return `${resolve('/play')}?${query}`;
	}

	function select(who: Opponent) {
		void goto(setupUrl(who, step), { replace: true, reset: false });
	}

	function choose(who: Opponent = opponent) {
		pushed = true;
		void goto(setupUrl(who, 'options'));
	}

	function back() {
		if (pushed) history.back();
		else void goto(setupUrl(opponent, 'opponent'), { replace: true });
	}

	/** A friend on this device: their options beside the bots where they show, else pushed. */
	function friendHere() {
		if (optionsPanel.checkVisibility()) select(FRIEND);
		else choose(FRIEND);
	}

	/** Enter on an opponent: start right away where the options are on screen, else open them. */
	function proceed(who: Opponent) {
		if (optionsPanel.checkVisibility()) void start(who);
		else choose(who);
	}

	// The start button glides to where the custom assists' switches, coming or going, leave it.
	$effect.pre(() => {
		void preset;
		if (!optionsPanel) return;
		void tick().then(glide(optionsPanel.querySelectorAll('.start')));
	});

	function pickPreset(value: 'challenge' | 'friendly' | 'custom') {
		custom = value === 'custom';
		if (value !== 'custom') assists = PRESETS[value];
	}

	async function start(who: Opponent = opponent) {
		if (starting) return;
		starting = true;
		const against = who === FRIEND ? null : (botById(who) ?? null);
		rememberChoice({ bot: against?.id ?? null, color, time });
		const side: Color = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
		await launch(
			newGame({
				bot: against,
				color: side,
				timeControl: TIME_CONTROLS.find((t) => t.id === time)?.control ?? null,
				assists,
				playerName: settings.current.playerName
			})
		);
	}
</script>

{#snippet portrait(size: number)}
	<span class="portrait" aria-hidden="true">
		{#if bot}
			<Avatar name={bot.name} face={faceOf(bot)} {size} />
		{:else}
			<span class="friend-face" style:--size="{size}px"><Icon name="handshake" /></span>
		{/if}
	</span>
{/snippet}

{#snippet nameplate()}
	{#if bot}
		<span class="name">{bot.name}</span> <span class="tabular rating">{bot.rating}</span>
	{:else}
		<span class="name">A friend on this device</span>
	{/if}
{/snippet}

{#snippet greeting(tail: 'bottom' | 'start')}
	{#if bot}
		<Bubble {tail}>{bot.lines.greet}</Bubble>
	{:else}
		<p class="blurb">Take turns on one board.</p>
	{/if}
{/snippet}

{#snippet opponentTile(choice: { value: Opponent }, checked: boolean)}
	{@const b = botById(choice.value)}
	{#if b}
		<span class="tile">
			<span class="tile-avatar" aria-hidden="true">
				<Avatar name={b.name} face={faceOf(b)} size={56} />
				{#if checked}
					<span
						class="tick"
						in:scale={{ start: 0.6, duration: duration('base'), easing: easeOut }}
						out:scale={{ start: 0.6, duration: duration('fast'), easing: easeIn }}
					>
						<Icon name="check" size={14} />
					</span>
				{/if}
			</span>
			<span class="tile-text">
				<span class="tile-name">{b.name} <span class="tabular rating">{b.rating}</span></span>
				<span class="blurb">{b.blurb}</span>
			</span>
		</span>
	{/if}
{/snippet}

{#snippet sideTile(choice: { value: string; label: string })}
	<span class="side">
		{#if choice.value === 'random'}
			<span class="kings">
				<img src={pieceUrl('cburnett', 'white', 'king')} alt="" />
				<img src={pieceUrl('cburnett', 'black', 'king')} alt="" />
			</span>
		{:else}
			<img src={pieceUrl('cburnett', choice.value as Color, 'king')} alt="" />
		{/if}
		{choice.label}
	</span>
{/snippet}

<PushedPage
	title={step === 'options' ? 'New game' : 'Play'}
	parent={step === 'options' ? setupUrl(opponent, 'opponent') : resolve('/')}
	back={false}
	wide
>
	<div class="setup" data-step={step}>
		<div class="opponents">
			<Section title="Friends">
				<List>
					<ListRow
						title="Play a friend online"
						subtitle="Send an invite link."
						href={resolve('/friend')}
					>
						{#snippet media()}<span class="row-icon"><Icon name="link" /></span>{/snippet}
					</ListRow>
					<ListRow
						title="A friend on this device"
						subtitle="Take turns on one board."
						onclick={friendHere}
					>
						{#snippet media()}<span class="row-icon"><Icon name="handshake" /></span>{/snippet}
						{#snippet trailing()}
							{#if opponent === FRIEND}
								<span class="picked"><Icon name="check" label="Picked" /></span>
							{:else}
								<span class="row-chevron"><Icon name="chevron" /></span>
							{/if}
						{/snippet}
					</ListRow>
				</List>
			</Section>

			<Section title="Bots" flush>
				<div class="grid">
					<Choices
						options={BOT_CHOICES}
						value={opponent}
						label="Opponent"
						onchange={select}
						onactivate={proceed}
						option={opponentTile}
					/>
				</div>
			</Section>

			<div class="dock">
				<div class="bar" aria-label="Selected opponent" role="group">
					<Swap key={opponent}>
						<div class="bar-who">
							{@render portrait(56)}
							<div class="bar-says">{@render greeting('start')}</div>
						</div>
					</Swap>
					<div class="bar-row">
						<div class="picked-one">
							<Swap key={opponent}><p class="bar-name">{@render nameplate()}</p></Swap>
						</div>
						<Button variant="primary" size="lg" onclick={() => choose()}>Choose</Button>
					</div>
				</div>
			</div>
		</div>

		<section class="options" aria-label="Game options" bind:this={optionsPanel}>
			<button type="button" class="back" onclick={back}>
				<Icon name="chevron" size={18} />
				Back
			</button>

			<Swap key={opponent}>
				<div class="hero">
					{@render portrait(80)}
					<div class="hero-text">
						<p class="hero-name">{@render nameplate()}</p>
						{@render greeting('start')}
					</div>
				</div>
			</Swap>

			<div class="field">
				<span class="label">{bot ? 'You play' : 'Bottom side'}</span>
				<div class="sides">
					<Choices options={COLORS} bind:value={color} label="Colour" option={sideTile} />
				</div>
			</div>

			<div class="field">
				<span class="label">Time</span>
				<div class="times">
					<Choices options={TIMES} bind:value={time} label="Time" />
				</div>
			</div>

			<div class="field">
				<span class="label">
					Assists
					{#if rated}
						<span
							class="rated"
							in:scale={{ start: 0.8, duration: duration('base'), easing: easeOut }}
							out:scale={{ start: 0.8, duration: duration('fast'), easing: easeIn }}
						>
							<Chip tone="positive">Rated</Chip>
						</span>
					{/if}
				</span>
				<Choices options={PRESET_OPTIONS} value={preset} label="Assists" onchange={pickPreset} />
				{#if preset === 'custom'}
					<div
						class="toggles"
						in:fly={{ y: -8, duration: duration('base'), easing: easeOut }}
						out:leave
					>
						{#each ASSIST_KEYS as key (key)}
							<Toggle
								label={ASSIST_LABELS[key]}
								checked={assists[key]}
								onchange={(on) => (assists = { ...assists, [key]: on })}
							/>
						{/each}
					</div>
				{/if}
			</div>

			<div class="start dock">
				<Button
					variant="primary"
					size="xl"
					block
					icon="pawn"
					onclick={() => start()}
					disabled={starting}
				>
					{bot ? `Play ${bot.name}` : 'Start'}
				</Button>
			</div>
		</section>
	</div>
</PushedPage>

<style>
	.setup {
		--dock: var(--safe-bottom);
		display: grid;
		gap: var(--space-5);
	}

	/* An option's name, in the display face over its choices. */
	.label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		min-height: 1.5rem;
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-md);
		font-weight: var(--weight-heavy);
	}

	.opponents {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	.grid {
		--choice-padding: var(--space-3) var(--space-2);
	}

	.tile {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		min-width: 0;
	}

	.tile-avatar {
		position: relative;
		display: inline-flex;
	}

	.tick {
		position: absolute;
		right: -6px;
		bottom: -6px;
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border: 2px solid var(--surface);
		border-radius: 50%;
		background: var(--primary);
		color: var(--on-primary);
	}

	.tile-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.tile-name,
	.name {
		color: var(--text-strong);
		font-family: var(--font-display);
		font-weight: var(--weight-heavy);
	}

	.rating {
		color: var(--text-muted);
		font-weight: var(--weight-medium);
		font-size: var(--text-sm);
	}

	.tile .blurb {
		display: none;
	}

	.blurb {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-regular);
	}

	.portrait {
		display: inline-flex;
	}

	.friend-face {
		display: grid;
		place-items: center;
		width: var(--size);
		height: var(--size);
		border-radius: var(--radius-md);
		background: var(--surface-3);
		color: var(--text-muted);
	}

	.row-icon,
	.row-chevron {
		display: flex;
		color: var(--text-muted);
	}

	.row-chevron {
		color: var(--text-faint);
	}

	.picked {
		display: flex;
		color: var(--primary);
	}

	/*
	 * A control docked at the foot of the screen. Its background runs on under the home
	 * indicator, so nothing scrolls below it, and the content above fades into it.
	 */
	.dock {
		position: sticky;
		bottom: 0;
		z-index: 5;
		padding-block: var(--space-2) calc(var(--space-2) + var(--dock));
		background: var(--bg);
	}

	.dock::before {
		content: '';
		position: absolute;
		inset: auto 0 100% 0;
		height: var(--edge-fade);
		background: var(--fade-into-bg);
		pointer-events: none;
	}

	/*
	 * The picked opponent, on a panel risen from the foot of the screen: their face and what they
	 * say, their name, and Choose.
	 */
	.bar {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4) var(--space-4) calc(var(--space-3) + var(--dock));
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		background: var(--surface);
		box-shadow: var(--shadow-up);
		animation: rise var(--dur-slow) var(--ease);
	}

	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 12px;
		}
	}

	.bar-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.rated {
		display: inline-flex;
	}

	.picked-one {
		flex: 1;
		min-width: 0;
	}

	.bar-who {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 3.5rem;
	}

	.bar-says {
		flex: 1;
		min-width: 0;
	}

	.bar-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		font-size: var(--text-xl);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bar-name .rating {
		font-size: var(--text-md);
	}

	.options {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	/* A short phone sets the options closer, so they fit over Start without a scroll. */
	@media (max-height: 700px) {
		.options {
			gap: var(--space-4);
		}
	}

	.back {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		align-self: flex-start;
		min-height: 2.75rem;
		margin: calc(-1 * var(--space-3)) 0 calc(-1 * var(--space-2)) calc(-1 * var(--space-2));
		padding: 0 var(--space-3) 0 var(--space-1);
		border: 0;
		border-radius: var(--radius-md);
		background: none;
		color: var(--text-muted);
		font-weight: var(--weight-medium);
	}

	@media (hover: hover) {
		.back:hover {
			background: var(--surface-2);
			color: var(--text);
		}
	}

	.back :global(.icon) {
		rotate: 180deg;
	}

	.hero {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}

	.hero-text {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-2);
		min-width: 0;
	}

	.hero-name {
		font-size: var(--text-2xl);
		line-height: var(--leading-tight);
	}

	.hero-name .rating {
		font-size: var(--text-lg);
	}

	.hero :global(.bubble) {
		font-size: var(--text-sm);
	}

	/* Holds the custom assists' switches in place while they fade out of the flow. */
	.field {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.sides {
		--choice-padding: var(--space-3) var(--space-2);
	}

	.side {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
	}

	.side img {
		width: 2.25rem;
		height: 2.25rem;
	}

	.kings {
		display: flex;
	}

	.kings img {
		width: 1.75rem;
		margin-inline: -0.25rem;
	}

	.toggles {
		display: grid;
		column-gap: var(--space-6);
		padding-top: var(--space-1);
	}

	/* A phone steps back with its nav bar. */
	@media (max-width: 759px) {
		.back {
			display: none;
		}
	}

	@media (max-width: 899px) {
		/*
		 * The dock is the page's foot and clears the home indicator itself. The setup takes back
		 * the page's room under it, so the dock's container ends at the screen's foot and a sticky
		 * dock stays there to the end of the scroll.
		 */
		.setup {
			margin-bottom: calc(-1 * var(--page-foot));
		}

		.setup[data-step='opponent'] .options,
		.setup[data-step='options'] .opponents {
			display: none;
		}

		/* The picked opponent's panel runs edge to edge, the foot of the screen its own. */
		.opponents .dock {
			margin-inline: calc(-1 * var(--space-4));
			padding: 0;
			background: none;
		}

		.opponents .dock::before {
			display: none;
		}

		.grid {
			--columns: 3;
		}
	}

	@media (min-width: 600px) and (max-width: 899px) {
		.grid {
			--columns: 4;
		}
	}

	@media (min-width: 900px) {
		.setup {
			grid-template-columns: minmax(0, 1fr) 27rem;
			align-items: start;
			gap: var(--space-6);
		}

		.grid {
			--columns: 2;
		}

		.tile {
			flex-direction: row;
			align-items: center;
			gap: var(--space-3);
			text-align: left;
		}

		.tile .blurb {
			display: block;
		}

		.opponents .dock,
		.back {
			display: none;
		}

		.options {
			position: sticky;
			top: var(--space-6);
			gap: var(--space-4);
			padding: var(--space-5) var(--space-5) 0;
			border-radius: var(--radius-lg);
			background: var(--surface);
		}

		.hero-name {
			font-size: var(--text-2xl);
		}

		.side {
			flex-direction: row;
			gap: var(--space-2);
		}

		.side img {
			width: 1.5rem;
			height: 1.5rem;
		}

		.kings img {
			width: 1.25rem;
			height: 1.25rem;
		}

		.sides {
			--choice-padding: var(--space-1) var(--space-2);
		}

		.toggles {
			grid-template-columns: 1fr 1fr;
			column-gap: var(--space-4);
		}

		.start::before {
			display: none;
		}

		.start {
			bottom: 0;
			padding: var(--space-4) 0 var(--space-5);
			border-top: 1px solid var(--border);
			border-radius: 0 0 var(--radius-lg) var(--radius-lg);
			background: var(--surface);
		}
	}
</style>
