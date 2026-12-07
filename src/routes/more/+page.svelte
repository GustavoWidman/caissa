<script lang="ts">
	import { resolve } from '$app/paths';
	import Face from '#lib/faces/Face.svelte';
	import { ownFaceSpec } from '#lib/faces/own.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import type { IconName } from '#lib/ui/icons.ts';
	import IconTile, { type Tint } from '#lib/ui/IconTile.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Page from '#lib/ui/Page.svelte';

	const GROUPS: readonly (readonly {
		title: string;
		href: string;
		icon: IconName;
		tint: Tint;
	}[])[] = [
		[{ title: 'Account', href: resolve('/account'), icon: 'sync', tint: 'blue' }],
		[
			{ title: 'Appearance', href: resolve('/more/appearance'), icon: 'palette', tint: 'purple' },
			{ title: 'Gameplay', href: resolve('/more/gameplay'), icon: 'pawn', tint: 'green' },
			{
				title: 'Assists in new games',
				href: resolve('/more/assists'),
				icon: 'hint',
				tint: 'yellow'
			}
		],
		[
			{ title: 'Data', href: resolve('/more/data'), icon: 'data', tint: 'grey' },
			{ title: 'About', href: resolve('/more/about'), icon: 'info', tint: 'teal' }
		]
	];
</script>

<Page title="More">
	<div class="groups">
		<div class="profile">
			<List>
				<ListRow
					title="Profile"
					subtitle={settings.current.playerName}
					href={resolve('/more/profile')}
				>
					{#snippet media()}<Face spec={ownFaceSpec(settings.current.face)} size={48} />{/snippet}
				</ListRow>
			</List>
		</div>
		{#each GROUPS as group, i (i)}
			<List>
				{#each group as row (row.href)}
					<ListRow title={row.title} href={row.href}>
						{#snippet media()}<IconTile icon={row.icon} tint={row.tint} />{/snippet}
					</ListRow>
				{/each}
			</List>
		{/each}
	</div>
</Page>

<style>
	.groups {
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}

	/* The profile leads, its face larger than the icons under it, as a phone's settings lead. */
	.profile {
		--row-media: 48px;
		display: contents;
	}

	.profile :global(.title) {
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
	}
</style>
