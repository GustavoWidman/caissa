<script lang="ts">
	import { page } from '$app/state';
	import { BOTS, botById, type BotId } from '#lib/bots/roster.ts';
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
	import Button from '#lib/ui/Button.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import { lastChoice, launch, rememberChoice, type SetupChoice } from './handoff.ts';

	const last = lastChoice();
	const FRIEND = 'friend';

	/** `?opponent=friend` or `?opponent=<bot id>` preselects; otherwise the last choice. */
	const asked = page.url.searchParams.get('opponent');
	const remembered = last.bot === null ? FRIEND : last.bot;
	const wanted = asked ?? remembered ?? '';
	let opponent = $state<string>(wanted === FRIEND ? FRIEND : (botById(wanted)?.id ?? BOTS[0]!.id));
	let color = $state<SetupChoice['color']>(last.color ?? 'white');
	let time = $state(TIME_CONTROLS.some((t) => t.id === last.time) ? last.time! : 'none');
	let assists = $state<Assists>(settings.current.assists);
	let custom = $state(presetOf(settings.current.assists) === null);
	let starting = $state(false);

	const bot = $derived(opponent === FRIEND ? null : (botById(opponent as BotId) ?? null));
	const preset = $derived(custom ? 'custom' : (presetOf(assists) ?? 'custom'));
	const rated = $derived(bot !== null && isUnaided(assists));

	const COLORS = [
		{ value: 'white', label: 'White' },
		{ value: 'random', label: 'Random' },
		{ value: 'black', label: 'Black' }
	] as const;

	const PRESET_OPTIONS = [
		{ value: 'challenge', label: 'Challenge' },
		{ value: 'friendly', label: 'Friendly' },
		{ value: 'custom', label: 'Custom' }
	] as const;

	function pickPreset(value: 'challenge' | 'friendly' | 'custom') {
		custom = value === 'custom';
		if (value !== 'custom') assists = PRESETS[value];
	}

	async function start() {
		if (starting) return;
		starting = true;
		rememberChoice({ bot: bot?.id ?? null, color, time });
		const side: Color = color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color;
		await launch(
			newGame({
				bot,
				color: side,
				timeControl: TIME_CONTROLS.find((t) => t.id === time)?.control ?? null,
				assists: $state.snapshot(assists),
				playerName: settings.current.playerName
			})
		);
	}
</script>

<Page title="Play" wide>
	<div class="setup">
		<section class="opponents" aria-labelledby="opponent-title">
			<h2 id="opponent-title" class="section-title">Opponent</h2>
			<div class="bots" role="radiogroup" aria-labelledby="opponent-title">
				{#each BOTS as b (b.id)}
					<button
						type="button"
						role="radio"
						aria-checked={opponent === b.id}
						class="bot"
						onclick={() => (opponent = b.id)}
					>
						<Avatar name={b.name} hue={b.hue} size={44} />
						<span class="bot-text">
							<span class="bot-name">{b.name} <span class="tabular rating">{b.rating}</span></span>
							<span class="blurb">{b.blurb}</span>
						</span>
					</button>
				{/each}
				<button
					type="button"
					role="radio"
					aria-checked={opponent === FRIEND}
					class="bot friend"
					onclick={() => (opponent = FRIEND)}
				>
					<Avatar name="Friend" size={44} />
					<span class="bot-text">
						<span class="bot-name">A friend on this device</span>
						<span class="blurb">Take turns on one board.</span>
					</span>
				</button>
			</div>
		</section>

		<aside class="panel card" aria-label="Game options">
			{#if bot}
				<div class="detail" style:--hue={bot.hue}>
					<Avatar name={bot.name} hue={bot.hue} size={64} />
					<div class="detail-text">
						<p class="detail-name">{bot.name} <span class="tabular rating">{bot.rating}</span></p>
						<p class="detail-blurb">{bot.blurb}</p>
						<p class="speech">{bot.lines.greet}</p>
					</div>
				</div>
			{:else}
				<div class="detail">
					<Avatar name="Friend" size={64} />
					<div class="detail-text">
						<p class="detail-name">A friend on this device</p>
						<p class="detail-blurb">Take turns on one board.</p>
					</div>
				</div>
			{/if}

			<div class="field">
				<span class="field-label" id="color-label">{bot ? 'You play' : 'Bottom side'}</span>
				<Segmented options={COLORS} bind:value={color} label="Colour" />
			</div>

			<div class="field">
				<span class="field-label" id="time-label">Time</span>
				<div class="chips" role="radiogroup" aria-labelledby="time-label">
					{#each TIME_CONTROLS as t (t.id)}
						<button
							type="button"
							role="radio"
							class="chip tabular"
							aria-checked={time === t.id}
							onclick={() => (time = t.id)}
						>
							{t.label}
						</button>
					{/each}
				</div>
			</div>

			<div class="field">
				<span class="field-label">
					Assists
					{#if rated}<span class="badge">Rated</span>{/if}
				</span>
				<Segmented options={PRESET_OPTIONS} value={preset} label="Assists" onchange={pickPreset} />
				{#if preset === 'custom'}
					<div class="toggles">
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

			<div class="start">
				<Button variant="primary" size="xl" block icon="pawn" onclick={start} disabled={starting}>
					{bot ? `Play ${bot.name}` : 'Start'}
				</Button>
			</div>
		</aside>
	</div>
</Page>

<style>
	.setup {
		display: grid;
		gap: var(--space-5);
	}

	.section-title,
	.field-label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-sm);
		font-weight: 700;
		color: var(--text-muted);
	}

	.section-title {
		margin-bottom: var(--space-3);
	}

	.bots {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
		gap: var(--space-2);
	}

	.bot {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
		padding: var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		text-align: left;
		cursor: pointer;
		transition:
			background-color var(--dur-fast),
			border-color var(--dur-fast);
	}

	.bot:hover {
		background: var(--surface-2);
	}

	.bot[aria-checked='true'] {
		border-color: var(--primary);
		outline: 1px solid var(--primary);
		outline-offset: -2px;
		background: color-mix(in srgb, var(--primary) 8%, var(--surface));
	}

	.bot-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 2px;
	}

	.bot-name,
	.detail-name {
		font-weight: 700;
	}

	.rating {
		color: var(--text-muted);
		font-weight: 600;
		font-size: var(--text-sm);
	}

	.blurb {
		font-size: var(--text-sm);
		color: var(--text-muted);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		padding: var(--space-5);
	}

	.detail {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
	}

	.detail-text {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
	}

	.detail-name {
		font-size: var(--text-lg);
	}

	.speech {
		position: relative;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}

	.detail-blurb {
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.chips {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--space-2);
	}

	.chip {
		min-height: 2.5rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: 650;
		cursor: pointer;
		transition:
			background-color var(--dur-fast),
			border-color var(--dur-fast);
	}

	.chip:hover {
		background: var(--surface-2);
	}

	.chip[aria-checked='true'] {
		border-color: var(--primary);
		background: color-mix(in srgb, var(--primary) 14%, var(--surface));
	}

	.badge {
		padding: 1px var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--primary);
		color: var(--on-primary);
		font-size: var(--text-xs);
		font-weight: 750;
	}

	.toggles {
		display: flex;
		flex-direction: column;
		padding-top: var(--space-1);
	}

	.start {
		position: sticky;
		bottom: calc(var(--tabbar-height) + var(--safe-bottom) + var(--space-3));
		z-index: 5;
	}

	@media (max-width: 599px) {
		.bots {
			grid-template-columns: 1fr 1fr;
		}

		.bot {
			flex-direction: column;
			align-items: flex-start;
			gap: var(--space-2);
		}

		.blurb {
			font-size: var(--text-xs);
		}
	}

	@media (min-width: 900px) {
		.setup {
			grid-template-columns: minmax(0, 1fr) 24rem;
			align-items: start;
			gap: var(--space-6);
		}

		.panel {
			position: sticky;
			top: var(--space-6);
		}

		.start {
			position: static;
		}
	}
</style>
