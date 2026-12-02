<script lang="ts">
	import { onMount } from 'svelte';
	import { settings } from '#lib/store/settings.svelte.ts';
	import { hostRoom, lastTerms } from '../p/rooms.ts';

	// Every way in to playing a friend lands here, and leaves for a new room's lobby at once.
	onMount(() => void hostRoom(lastTerms(settings.current.assists)));
</script>

<svelte:head>
	<title>Play a friend · caissa</title>
</svelte:head>
