<script lang="ts">
	import { settings } from '#lib/store/settings.svelte.ts';
	import Sheet from '#lib/ui/Sheet.svelte';
	import { APPLE, comboKeys, matches } from './combo.ts';
	import { ignored } from './guard.ts';
	import { HELP, SHORTCUTS, appliesOn, combosOf } from './registry.ts';
	import { active, reachable, runs } from './shortcuts.svelte.ts';

	let open = $state(false);

	const typing = $derived(settings.current.typeMoves);
	const bindings = $derived(active.current);
	const screen = $derived(bindings?.screen() ?? null);
	const rows = $derived(
		SHORTCUTS.filter(
			(s) =>
				appliesOn(s, screen) &&
				reachable(s) &&
				(s === HELP || bindings?.actions[s.id] !== undefined)
		).map((s) => ({
			id: s.id,
			label: s.label,
			combos: combosOf(s, typing).map((combo) => comboKeys(combo)),
			ready: s === HELP || runs(bindings?.actions[s.id])
		}))
	);

	function onkeydown(event: KeyboardEvent) {
		if (!HELP.combos.some((combo) => matches(combo, event))) return;
		if (!open && ignored(event)) return;
		event.preventDefault();
		open = !open;
	}
</script>

<svelte:window {onkeydown} />

<Sheet bind:open title="Keyboard shortcuts">
	{#if typing && bindings?.typing}
		<p class="note">
			Typed moves are on, so letter shortcuts need {APPLE ? 'Option' : 'Alt'}.
		</p>
	{/if}
	<dl class="shortcuts">
		{#each rows as row (row.id)}
			<div class="row" class:idle={!row.ready}>
				<dt>{row.label}</dt>
				<dd>
					{#each row.combos as keys, i (i)}
						{#if i > 0}<span class="or">or</span>{/if}
						<span class="combo">
							{#each keys as key, j (j)}<kbd>{key}</kbd>{/each}
						</span>
					{/each}
				</dd>
			</div>
		{/each}
	</dl>
</Sheet>

<style>
	.note {
		padding-bottom: var(--space-3);
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.shortcuts {
		display: flex;
		flex-direction: column;
		margin: 0;
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		min-height: 2.5rem;
		border-bottom: 1px solid var(--border);
	}

	.row:last-child {
		border-bottom: 0;
	}

	.row.idle {
		opacity: 0.45;
	}

	dd {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-1);
		margin: 0;
	}

	.combo {
		display: inline-flex;
		gap: 2px;
	}

	.or {
		color: var(--text-faint);
		font-size: var(--text-xs);
	}

	kbd {
		min-width: 1.6rem;
		padding: 2px var(--space-2);
		border: 1px solid var(--border-strong);
		border-bottom-width: 2px;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 650;
		text-align: center;
	}
</style>
