<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { keyName } from '#lib/board/drawing.ts';
	import { playSound } from '#lib/sound/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Section from '#lib/ui/Section.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import Screen from '../Screen.svelte';

	const s = $derived(settings.current);

	/** The volume under a finger dragging the slider, saved once the finger lets go. */
	let sliding = $state<number | null>(null);
	const volume = $derived(sliding ?? s.sound.volume);

	/** A keyboard and a mouse, which typing moves and drawing with a held key are for. */
	const desk = new MediaQuery('(hover: hover) and (pointer: fine)');

	const ANIMATION_OPTIONS = [
		{ value: 'off', label: 'Off' },
		{ value: 'fast', label: 'Fast' },
		{ value: 'normal', label: 'Normal' },
		{ value: 'slow', label: 'Slow' }
	] as const;

	const SOUND_THEME_OPTIONS = [
		{ value: 'wood', label: 'Wood' },
		{ value: 'glass', label: 'Glass' },
		{ value: 'synth', label: 'Synth' }
	] as const;

	const DRAW_KEY_OPTIONS = [
		...(['alt', 'ctrl', 'shift', 'meta'] as const).map((value) => ({
			value,
			label: keyName(value)
		})),
		{ value: 'off', label: 'Off' }
	] as const;
</script>

<Screen title="Gameplay">
	<Section title="Moves">
		<List>
			<Toggle
				label="Show legal moves"
				checked={s.showLegalMoves}
				onchange={(showLegalMoves) => settings.update({ showLegalMoves })}
			/>
			<Toggle
				label="Highlight last move"
				checked={s.highlightLastMove}
				onchange={(highlightLastMove) => settings.update({ highlightLastMove })}
			/>
			<Toggle
				label="Celebrate brilliant moves"
				checked={s.celebrateBrilliant}
				onchange={(celebrateBrilliant) => settings.update({ celebrateBrilliant })}
			/>
			<Toggle
				label="Premoves"
				description="Queue moves during the opponent's turn."
				checked={s.premoves}
				onchange={(premoves) => settings.update({ premoves })}
			/>
			<Toggle
				label="Always promote to a queen"
				checked={s.autoQueen}
				onchange={(autoQueen) => settings.update({ autoQueen })}
			/>
			<Toggle
				label="Confirm before resigning"
				checked={s.confirmResign}
				onchange={(confirmResign) => settings.update({ confirmResign })}
			/>
			<ListRow title="Animation">
				{#snippet trailing()}
					<Segmented
						label="Animation"
						options={ANIMATION_OPTIONS}
						value={s.animation}
						onchange={(animation) => settings.update({ animation })}
					/>
				{/snippet}
			</ListRow>
		</List>
	</Section>

	<Section title="Sound">
		<List>
			<Toggle
				label="Sounds"
				checked={s.sound.enabled}
				onchange={(enabled) => settings.update({ sound: { ...s.sound, enabled } })}
			/>
			<ListRow title="Volume" label disabled={!s.sound.enabled}>
				{#snippet trailing()}
					<input
						class="slider"
						type="range"
						min="0"
						max="1"
						step="0.05"
						value={volume}
						disabled={!s.sound.enabled}
						style:--fill="{volume * 100}%"
						oninput={(e) => (sliding = Number(e.currentTarget.value))}
						onchange={(e) => {
							settings.update({ sound: { ...s.sound, volume: Number(e.currentTarget.value) } });
							sliding = null;
							playSound('move');
						}}
					/>
				{/snippet}
			</ListRow>
			<ListRow title="Theme" disabled={!s.sound.enabled}>
				{#snippet trailing()}
					<Segmented
						label="Sound theme"
						options={SOUND_THEME_OPTIONS}
						value={s.sound.theme}
						disabled={!s.sound.enabled}
						onchange={(theme) => {
							settings.update({ sound: { ...s.sound, theme } });
							void playSound('move');
						}}
					/>
				{/snippet}
			</ListRow>
		</List>
	</Section>

	{#if desk.current}
		<Section title="Keyboard and mouse">
			<List>
				<Toggle
					label="Type moves with the keyboard"
					description={`Letter shortcuts then need ${keyName('alt')}.`}
					checked={s.typeMoves}
					onchange={(typeMoves) => settings.update({ typeMoves })}
				/>
				<ListRow
					title="Draw with left click while holding"
					subtitle={`On a right-drag the key picks a colour instead: Shift or Ctrl red, ${keyName('alt')} or ${keyName('meta')} blue.`}
					stacked
				>
					{#snippet trailing()}
						<Segmented
							label="Draw with left click while holding"
							options={DRAW_KEY_OPTIONS}
							value={s.drawKey}
							onchange={(drawKey) => settings.update({ drawKey })}
						/>
					{/snippet}
				</ListRow>
			</List>
		</Section>
	{/if}
</Screen>

<style>
	.slider {
		flex: 1 1 8rem;
		max-width: 16rem;
		min-width: 0;
		height: 2.75rem;
		appearance: none;
		-webkit-appearance: none;
		background: transparent;
		accent-color: var(--primary);
	}

	.slider::-webkit-slider-runnable-track {
		height: 6px;
		border-radius: var(--radius-full);
	}

	.slider::-webkit-slider-thumb {
		-webkit-appearance: none;
		width: 1.5rem;
		height: 1.5rem;
		margin-top: calc(3px - 0.75rem);
		border-radius: 50%;
		background: var(--thumb);
		box-shadow:
			0 0 0 1px var(--border-strong),
			var(--shadow-1);
	}

	.slider::-moz-range-track {
		height: 6px;
		border-radius: var(--radius-full);
		background: var(--track);
	}

	.slider::-moz-range-progress {
		height: 6px;
		border-radius: var(--radius-full);
		background: var(--primary);
	}

	.slider::-moz-range-thumb {
		width: 1.5rem;
		height: 1.5rem;
		border: 0;
		border-radius: 50%;
		background: var(--thumb);
		box-shadow: 0 0 0 1px var(--border-strong);
	}
</style>
