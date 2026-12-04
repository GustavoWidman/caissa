<script lang="ts">
	import { ASSIST_LABELS } from '#lib/game/setup.ts';
	import { ASSIST_KEYS } from '#lib/store/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import List from '#lib/ui/List.svelte';
	import Toggle from '#lib/ui/Toggle.svelte';
	import Preview from '../Preview.svelte';
	import Screen from '../Screen.svelte';

	const assists = $derived(settings.current.assists);
</script>

<Screen title="Assists in new games">
	{#snippet preview()}<Preview assists />{/snippet}

	<List>
		{#each ASSIST_KEYS as key (key)}
			<Toggle
				label={ASSIST_LABELS[key]}
				checked={assists[key]}
				onchange={(on) => settings.update({ assists: { ...assists, [key]: on } })}
			/>
		{/each}
	</List>
</Screen>
