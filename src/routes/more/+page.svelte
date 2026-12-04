<script lang="ts">
	import { resolve } from '$app/paths';
	import Face from '#lib/faces/Face.svelte';
	import { ownFaceSpec } from '#lib/faces/own.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import type { IconName } from '#lib/ui/icons.ts';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Page from '#lib/ui/Page.svelte';

	const GROUPS: readonly (readonly { title: string; href: string; icon: IconName }[])[] = [
		[{ title: 'Account', href: resolve('/account'), icon: 'sync' }],
		[
			{ title: 'Appearance', href: resolve('/more/appearance'), icon: 'board' },
			{ title: 'Gameplay', href: resolve('/more/gameplay'), icon: 'pawn' },
			{ title: 'Assists in new games', href: resolve('/more/assists'), icon: 'hint' }
		],
		[
			{ title: 'Data', href: resolve('/more/data'), icon: 'data' },
			{ title: 'About', href: resolve('/more/about'), icon: 'info' }
		]
	];
</script>

<Page title="More">
	<div class="groups">
		<List>
			<ListRow
				title={settings.current.playerName}
				subtitle="Name and face"
				href={resolve('/more/profile')}
			>
				{#snippet media()}<Face spec={ownFaceSpec(settings.current.face)} size={36} />{/snippet}
			</ListRow>
			{#each GROUPS[0] as row (row.href)}
				<ListRow title={row.title} href={row.href}>
					{#snippet media()}<span class="icon"><Icon name={row.icon} /></span>{/snippet}
				</ListRow>
			{/each}
		</List>
		{#each GROUPS.slice(1) as group, i (i)}
			<List>
				{#each group as row (row.href)}
					<ListRow title={row.title} href={row.href}>
						{#snippet media()}<span class="icon"><Icon name={row.icon} /></span>{/snippet}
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
		width: 100%;
		max-width: 40rem;
	}

	.icon {
		display: flex;
		color: var(--text-muted);
	}
</style>
