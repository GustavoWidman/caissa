<script lang="ts">
	import type { LinkState } from '#lib/online/index.ts';

	interface Props {
		state: LinkState;
	}

	let { state }: Props = $props();

	const LABEL: Readonly<Record<LinkState, string>> = {
		connecting: 'Connecting',
		relayed: 'Relayed connection',
		direct: 'Direct connection',
		reconnecting: 'Reconnecting',
		closed: 'Disconnected'
	};
</script>

<span class="chip {state}" role="status">{LABEL[state]}</span>

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-xs);
		font-weight: 650;
		white-space: nowrap;
		color: var(--text-muted);
	}

	.chip::before {
		content: '';
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: currentColor;
	}

	.relayed,
	.direct {
		color: light-dark(color-mix(in srgb, var(--primary-edge) 80%, var(--text)), var(--primary));
	}

	.connecting,
	.reconnecting {
		color: var(--warning);
	}

	.closed {
		color: var(--danger);
	}

	@media (prefers-reduced-motion: no-preference) {
		.connecting::before,
		.reconnecting::before {
			animation: pulse 1.2s var(--ease) infinite alternate;
		}
	}

	@keyframes pulse {
		to {
			opacity: 0.3;
		}
	}
</style>
