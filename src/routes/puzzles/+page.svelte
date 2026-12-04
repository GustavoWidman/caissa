<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { CATALOG, countOf } from '#lib/puzzles/catalog.ts';
	import { offlinePuzzles as offline } from '#lib/puzzles/offline.svelte.ts';
	import { puzzleRating, ratingChange, streakOf } from '#lib/puzzles/rating.ts';
	import { MIX_LABEL, THEME_GROUPS, themeLabel } from '#lib/puzzles/themes.ts';
	import type { PuzzleRecord } from '#lib/store/index.ts';
	import Button from '#lib/ui/Button.svelte';
	import Choices from '#lib/ui/Choices.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Page from '#lib/ui/Page.svelte';
	import Section from '#lib/ui/Section.svelte';
	import { getStore } from '../store.ts';
	import Results from './Results.svelte';
	import Score from './Score.svelte';

	/** The mix's value among the theme choices, which no theme of the catalog takes. */
	const MIX = '';

	const fmt = new Intl.NumberFormat('en');
	const count = (theme: string) => countOf(CATALOG, theme === MIX ? null : theme);

	const THEMES = [
		{ value: MIX, label: MIX_LABEL, wide: true },
		...THEME_GROUPS.flatMap((group) =>
			group.themes
				.filter((theme) => count(theme) > 0)
				.map((theme) => ({ value: theme, label: themeLabel(theme), group: group.label }))
		)
	];

	/** Every puzzle dealt, newest first, once the store has answered. */
	let records = $state.raw<readonly PuzzleRecord[] | null>(null);
	/** The theme the next puzzles train: the one last trained, until the player picks another. */
	let theme = $state(MIX);

	onMount(() => {
		void offline.check();
		void (async () => {
			const store = await getStore();
			const list = (await store?.puzzles.list().catch(() => undefined)) ?? [];
			const last = list[0]?.theme ?? MIX;
			theme = count(last) > 0 ? last : MIX;
			records = list;
		})();
	});

	const standing = $derived(puzzleRating(records ?? []));
	const latest = $derived(standing.history.at(-1));
	const change = $derived(latest ? ratingChange(standing, latest.id) : null);
	/** The puzzle left unfinished, which the solve screen resumes while its theme stays picked. */
	const open = $derived(records?.[0] && !records[0].done ? records[0] : null);
	const resumes = $derived(!!open && (open.theme ?? MIX) === theme);
	const solve = $derived(
		theme === MIX
			? resolve('/puzzles/solve')
			: `${resolve('/puzzles/solve')}?${new URLSearchParams({ theme })}`
	);
</script>

{#snippet themeTile(choice: { value: string; label: string })}
	<span class="tile">
		<span class="name">{choice.label}</span>
		<span class="count tabular">{fmt.format(count(choice.value))}</span>
	</span>
{/snippet}

<Page title="Puzzles">
	<section class="card padded standing" aria-label="Your puzzle rating" class:loading={!records}>
		<div class="top">
			<span class="caption">Puzzle rating</span>
			<Score rating={records ? Math.round(standing.rating) : null} {change} size="lg" />
		</div>
		{#if standing.history.length}
			<Results records={records ?? []} streak={streakOf(standing)} />
		{/if}
		<Button variant="primary" size="xl" block icon="puzzle" href={solve}>
			{resumes ? 'Continue puzzle' : 'Solve puzzles'}
		</Button>
		{#if offline.state.kind === 'saved'}
			<p class="offline">
				<Icon name="check" size={16} />
				All {fmt.format(offline.puzzles)} puzzles play offline.
			</p>
		{:else if offline.state.kind === 'idle'}
			<p class="offline">
				<Icon name="download" size={16} />
				<a class="hit-area" href={resolve('/more/data')}>Save every puzzle for offline play</a>
			</p>
		{/if}
	</section>

	<Section title="Theme" flush>
		<div class="themes">
			<Choices options={THEMES} bind:value={theme} label="Theme" option={themeTile} />
		</div>
	</Section>
</Page>

<style>
	.standing {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	/* Until the store answers, the rating keeps its place without a number that might change. */
	.loading .top :global(.score) {
		visibility: hidden;
	}

	.top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.caption {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.offline {
		--icon-stroke: 2;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.offline a {
		color: inherit;
	}

	.themes {
		--columns: 2;
		--choice-padding: var(--space-2) var(--space-3);
	}

	@media (min-width: 760px) {
		.themes {
			--columns: 3;
		}
	}

	.tile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		width: 100%;
		min-width: 0;
		text-align: left;
	}

	/* A long name takes a second line rather than losing its end. */
	.name {
		min-width: 0;
		line-height: var(--leading-snug);
	}

	.count {
		flex: none;
		color: var(--text-faint);
		font-size: var(--text-xs);
	}
</style>
