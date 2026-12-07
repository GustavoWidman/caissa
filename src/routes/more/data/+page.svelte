<script lang="ts">
	import { onMount } from 'svelte';
	import { randomOwnFace } from '#lib/faces/pick.ts';
	import { offlinePuzzles as offline } from '#lib/puzzles/offline.svelte.ts';
	import type { Store } from '#lib/store/index.ts';
	import { DEFAULT_SETTINGS, settings } from '#lib/store/settings.svelte.ts';
	import { session } from '#lib/sync/session.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import IconTile from '#lib/ui/IconTile.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { getStore } from '../../store.ts';
	import Screen from '../Screen.svelte';

	let store = $state<Store | null>(null);
	let storeChecked = $state(false);
	let status = $state('');
	let confirmErase = $state(false);
	/** Where erasing reaches, asked of a device that syncs. */
	let eraseReach = $state<'device' | 'everywhere'>('device');
	const linked = $derived(session.account.kind === 'linked');
	let fileInput: HTMLInputElement;

	onMount(async () => {
		void offline.check();
		store = await getStore();
		storeChecked = true;
	});

	const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1);
	const puzzleCount = new Intl.NumberFormat('en').format(offline.puzzles);
	const offlineNote = $derived.by(() => {
		const state = offline.state;
		switch (state.kind) {
			case 'downloading':
				return `${megabytes(state.saved)} of ${megabytes(offline.bytes)} MB`;
			case 'failed':
				return `Stopped at ${megabytes(state.saved)} of ${megabytes(offline.bytes)} MB`;
			case 'saved':
				return `${puzzleCount} puzzles saved on this device`;
			default:
				return `${puzzleCount} puzzles, ${megabytes(offline.bytes)} MB`;
		}
	});

	async function exportData() {
		if (!store) return;
		const blob = new Blob([await store.exportAll()], { type: 'application/json' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `caissa-${new Date().toISOString().slice(0, 10)}.json`;
		a.click();
		URL.revokeObjectURL(a.href);
	}

	async function importData(file: File | undefined) {
		if (!store || !file) return;
		try {
			const { games, puzzles } = await store.importAll(await file.text());
			const counted = (n: number, noun: string) => (n === 1 ? `1 ${noun}` : `${n} ${noun}s`);
			status = puzzles
				? `Imported ${counted(games, 'game')} and ${counted(puzzles, 'puzzle')}.`
				: `Imported ${counted(games, 'game')}.`;
		} catch {
			status = 'That file is not a caissa export.';
		}
		fileInput.value = '';
	}

	async function erase() {
		if (linked && eraseReach === 'device') {
			await session.eraseDevice();
			status = 'This device is erased and signed out.';
		} else await eraseAll();
	}

	async function eraseAll() {
		if (!store) return;
		const [games, puzzles] = await Promise.all([store.games.list(), store.puzzles.list()]);
		await Promise.all([
			...games.map((g) => store?.games.remove(g.id)),
			...puzzles.map((p) => store?.puzzles.remove(p.puzzle.id))
		]);
		const { updatedAt: _, ...defaults } = DEFAULT_SETTINGS;
		settings.update({ ...defaults, face: randomOwnFace() });
		status = 'All data erased.';
		void session.syncNow();
	}
</script>

<Screen title="Data">
	<List>
		<ListRow
			title="Games and settings"
			subtitle={linked ? 'Synced with your other devices.' : 'Kept on this device only.'}
		>
			{#snippet media()}<IconTile icon="data" tint="blue" />{/snippet}
			{#snippet trailing()}
				<Button size="sm" onclick={exportData} disabled={!store}>Export</Button>
				<Button size="sm" onclick={() => fileInput.click()} disabled={!store}>Import</Button>
				<input
					bind:this={fileInput}
					type="file"
					accept="application/json,.json"
					hidden
					onchange={(e) => importData(e.currentTarget.files?.[0])}
				/>
			{/snippet}
		</ListRow>
		{#if offline.state.kind !== 'unsupported'}
			<ListRow title="Offline puzzles">
				{#snippet media()}<IconTile icon="puzzle" tint="orange" />{/snippet}
				{#snippet subtitle()}<span class="tabular">{offlineNote}</span>{/snippet}
				{#snippet trailing()}
					{#if offline.state.kind === 'failed'}
						<Button size="sm" onclick={() => offline.download()}>Retry</Button>
					{:else if offline.state.kind !== 'saved'}
						<Button
							size="sm"
							onclick={() => offline.download()}
							disabled={offline.state.kind !== 'idle'}
						>
							Download
						</Button>
					{/if}
				{/snippet}
			</ListRow>
		{/if}
		<ListRow title="Erase all data">
			{#snippet media()}<IconTile icon="trash" tint="red" />{/snippet}
			{#snippet trailing()}
				<Button
					size="sm"
					variant="danger"
					onclick={() => {
						eraseReach = 'device';
						confirmErase = true;
					}}
					disabled={!store}
				>
					Erase
				</Button>
			{/snippet}
		</ListRow>
	</List>
	{#if storeChecked && !store}
		<p class="note warn">This browser blocks storage, so nothing is saved.</p>
	{/if}
	{#if status}<p class="note" role="status">{status}</p>{/if}
</Screen>

<Dialog
	bind:open={confirmErase}
	title="Erase all data?"
	confirmLabel="Erase"
	danger
	onconfirm={erase}
>
	{#if linked}
		<div class="reach" role="radiogroup" aria-label="Erase from">
			<label class="choice">
				<input type="radio" name="reach" value="device" bind:group={eraseReach} />
				<span class="text">
					<span class="label">This device only</span>
					<span class="description">Signs it out. Your other devices keep everything.</span>
				</span>
			</label>
			<label class="choice">
				<input type="radio" name="reach" value="everywhere" bind:group={eraseReach} />
				<span class="text">
					<span class="label">Every device</span>
					<span class="description">Deletes your games and puzzles from the account too.</span>
				</span>
			</label>
		</div>
	{:else}
		Every game, puzzle and setting on this device is deleted. Export first to keep a copy.
	{/if}
</Dialog>

<style>
	.note {
		margin-top: calc(-1 * var(--space-3));
		padding-left: var(--space-4);
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.warn {
		color: var(--warning);
	}

	.reach {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		margin-top: var(--space-2);
	}

	.choice {
		display: flex;
		align-items: flex-start;
		gap: var(--space-3);
		padding: var(--space-3);
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		background: var(--surface-2);
		cursor: pointer;
		transition: var(--transition-control);
	}

	.choice:has(input:checked) {
		border-color: var(--primary);
		box-shadow: var(--ring-selected);
		background: var(--primary-soft);
	}

	.choice input {
		flex: none;
		margin: 3px 0 0;
		accent-color: var(--danger);
	}

	.text {
		display: flex;
		flex-direction: column;
		gap: var(--space-half);
		min-width: 0;
	}

	.label {
		color: var(--text);
		font-weight: var(--weight-medium);
	}

	.description {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}
</style>
