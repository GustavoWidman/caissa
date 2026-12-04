<script lang="ts">
	import type { LinkState } from '#lib/online/index.ts';
	import Chip from './Chip.svelte';

	interface Props {
		state: LinkState;
	}

	let { state }: Props = $props();

	const LOOK: Readonly<
		Record<LinkState, { label: string; tone: 'positive' | 'warning' | 'danger'; busy?: true }>
	> = {
		connecting: { label: 'Connecting', tone: 'warning', busy: true },
		relayed: { label: 'Relayed connection', tone: 'positive' },
		direct: { label: 'Direct connection', tone: 'positive' },
		reconnecting: { label: 'Reconnecting', tone: 'warning', busy: true },
		closed: { label: 'Disconnected', tone: 'danger' }
	};
	const look = $derived(LOOK[state]);
</script>

<Chip tone={look.tone} dot={look.busy ? 'pulse' : true} role="status">{look.label}</Chip>
