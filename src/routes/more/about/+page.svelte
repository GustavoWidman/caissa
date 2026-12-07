<script lang="ts">
	import { VERSION, update } from '#lib/shell/update.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Screen from '../Screen.svelte';

	const CREDITS: readonly { title: string; subtitle: string; href: string; link: string }[] = [
		{
			title: 'Source code',
			subtitle: 'Free software under the GPL-3.0 or later.',
			href: 'https://github.com/GustavoWidman/caissa',
			link: 'GitHub'
		},
		{
			title: 'Maia 3',
			subtitle:
				"The human-like bots' model, by the University of Toronto's CSSLab, under the AGPL-3.0.",
			href: '/maia/LICENSE.md',
			link: 'License'
		},
		{
			title: 'Lichess puzzles',
			subtitle: 'The puzzles, from the Lichess puzzle database, in the public domain under CC0.',
			href: '/lichess-puzzles/LICENSE.md',
			link: 'License'
		},
		{
			title: 'Stockfish and piece sets',
			subtitle: 'Stockfish is GPL-3.0; the piece sets carry their own.',
			href: '/pieces/LICENSES.md',
			link: 'Licenses'
		},
		{
			title: 'Figtree',
			subtitle: 'The display face, by the Figtree Project Authors, under the SIL OFL 1.1.',
			href: '/fonts/figtree.OFL.txt',
			link: 'License'
		},
		{
			title: 'Phosphor Icons',
			subtitle: 'The icons, by Phosphor Icons, under the MIT License.',
			href: 'https://github.com/phosphor-icons/core/blob/main/LICENSE',
			link: 'License'
		}
	];
</script>

<Screen title="About">
	<List>
		<ListRow title="Version">
			{#snippet subtitle()}
				<span class="tabular">
					caissa {VERSION}{#if update.ready}, {update.version ?? 'a newer one'} ready{/if}
				</span>
			{/snippet}
			{#snippet trailing()}
				{#if update.ready}
					<Button size="sm" variant="primary" onclick={() => update.reload()}>Reload</Button>
				{/if}
			{/snippet}
		</ListRow>
	</List>

	<List>
		{#each CREDITS as credit (credit.title)}
			<ListRow title={credit.title} subtitle={credit.subtitle}>
				{#snippet trailing()}
					<Button size="sm" variant="ghost" href={credit.href}>{credit.link}</Button>
				{/snippet}
			</ListRow>
		{/each}
	</List>
</Screen>
