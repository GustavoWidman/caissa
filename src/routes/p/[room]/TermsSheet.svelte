<script lang="ts">
	import type { Color } from '#lib/chess/types.ts';
	import { ASSIST_LABELS, TIME_CONTROLS } from '#lib/game/setup.ts';
	import type { Role, Terms } from '#lib/online/index.ts';
	import { ASSIST_KEYS, type AssistKey, type Assists } from '#lib/store/index.ts';
	import Segmented from '#lib/ui/Segmented.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import Choices from '../../play/Choices.svelte';
	import { colorOf } from '../lobby.ts';

	interface Props {
		open: boolean;
		terms: Terms;
		role: Role;
		friend: string;
		onchange: (terms: Terms) => void;
	}

	let { open = $bindable(), terms, role, friend, onchange }: Props = $props();

	const them: Role = $derived(role === 'host' ? 'guest' : 'host');
	const sameAids = (t: Terms) => ASSIST_KEYS.every((k) => t.aids.host[k] === t.aids.guest[k]);
	/** Whether the aids are edited for both players at once. */
	let together = $state(true);
	$effect(() => {
		if (open) together = sameAids(terms);
	});

	const SIDES = [
		{ value: 'white', label: 'White' },
		{ value: 'random', label: 'Random' },
		{ value: 'black', label: 'Black' }
	] as const;

	const CUSTOM = 'custom';
	const clockId = $derived(
		terms.clock === null
			? 'none'
			: (TIME_CONTROLS.find(
					(t) =>
						t.control?.initialMs === terms.clock!.initialMs &&
						t.control.incrementMs === terms.clock!.incrementMs
				)?.id ?? CUSTOM)
	);
	const CLOCKS = [
		...TIME_CONTROLS.map((t) => ({ value: t.id, label: t.label })),
		{ value: CUSTOM, label: 'Custom' }
	];
	let custom = $state(false);
	const showCustom = $derived(custom || clockId === CUSTOM);

	function setSide(mine: Color | 'random') {
		const hostColor =
			mine === 'random' || role === 'host' ? mine : mine === 'white' ? 'black' : 'white';
		onchange({ ...terms, hostColor });
	}

	function setClock(id: string) {
		custom = id === CUSTOM;
		if (custom) {
			if (!terms.clock) onchange({ ...terms, clock: { initialMs: 300_000, incrementMs: 3_000 } });
			return;
		}
		onchange({ ...terms, clock: TIME_CONTROLS.find((t) => t.id === id)?.control ?? null });
	}

	function setCustom(minutes: number, seconds: number) {
		if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return;
		const initialMs = Math.round(Math.min(180, Math.max(0.5, minutes)) * 60_000);
		const incrementMs = Math.round(Math.min(180, Math.max(0, seconds)) * 1000);
		onchange({ ...terms, clock: { initialMs, incrementMs } });
	}

	function setAid(who: Role | 'both', key: AssistKey, on: boolean) {
		const set = (a: Assists) => ({ ...a, [key]: on });
		onchange({
			...terms,
			aids: {
				host: who === 'guest' ? terms.aids.host : set(terms.aids.host),
				guest: who === 'host' ? terms.aids.guest : set(terms.aids.guest)
			}
		});
	}

	function setTogether(on: boolean) {
		together = on;
		// One set for both: the friend gets this player's.
		if (on && !sameAids(terms))
			onchange({ ...terms, aids: { host: terms.aids[role], guest: terms.aids[role] } });
	}
</script>

{#snippet aids(who: Role | 'both')}
	{@const of = terms.aids[who === 'both' ? role : who]}
	{#each ASSIST_KEYS as key (key)}
		<Toggle
			label={ASSIST_LABELS[key]}
			description={key === 'takebacks' ? 'The other player must agree' : undefined}
			checked={of[key]}
			onchange={(on) => setAid(who, key, on)}
		/>
	{/each}
{/snippet}

<Sheet bind:open title="Terms">
	<div class="terms">
		<div class="field">
			<span class="label">You play</span>
			<Segmented
				options={SIDES}
				value={colorOf(terms, role)}
				label="Your side"
				onchange={setSide}
			/>
		</div>

		<div class="field">
			<span class="label">Clock</span>
			<div class="clocks">
				<Choices
					options={CLOCKS}
					value={showCustom ? CUSTOM : clockId}
					label="Clock"
					onchange={setClock}
				/>
			</div>
			{#if showCustom && terms.clock}
				{@const clock = terms.clock}
				<div class="custom">
					<label>
						<input
							type="number"
							inputmode="decimal"
							min="0.5"
							max="180"
							step="0.5"
							value={clock.initialMs / 60_000}
							onchange={(e) => setCustom(e.currentTarget.valueAsNumber, clock.incrementMs / 1000)}
						/>
						min
					</label>
					<span aria-hidden="true">+</span>
					<label>
						<input
							type="number"
							inputmode="decimal"
							min="0"
							max="180"
							step="1"
							value={clock.incrementMs / 1000}
							onchange={(e) => setCustom(clock.initialMs / 60_000, e.currentTarget.valueAsNumber)}
						/>
						s a move
					</label>
				</div>
			{/if}
		</div>

		<div class="field">
			<span class="label">Aids</span>
			<Toggle label="Same aids for both" checked={together} onchange={setTogether} />
			{#if together}
				<div class="toggles">{@render aids('both')}</div>
			{:else}
				<span class="sub">You</span>
				<div class="toggles">{@render aids(role)}</div>
				<span class="sub">{friend}</span>
				<div class="toggles">{@render aids(them)}</div>
			{/if}
		</div>
	</div>
</Sheet>

<style>
	.terms {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
		padding-bottom: var(--space-4);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.label {
		font-size: var(--text-sm);
		font-weight: var(--weight-bold);
		color: var(--text-muted);
	}

	.sub {
		margin-top: var(--space-2);
		font-size: var(--text-sm);
		font-weight: 650;
	}

	.clocks {
		--columns: 4;
	}

	.custom {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--text-muted);
	}

	.custom label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}

	.custom input {
		width: 5rem;
		padding: var(--space-2);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		color: var(--text);
		font: inherit;
		font-variant-numeric: tabular-nums;
	}

	.toggles {
		display: flex;
		flex-direction: column;
	}
</style>
