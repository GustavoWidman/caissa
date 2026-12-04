<script lang="ts">
	interface Props {
		/** A CSS length. */
		width?: string;
		/** A CSS length. */
		height?: string;
		/** A circle as wide as it is tall, for a face or an avatar. */
		circle?: boolean;
	}

	let { width = '100%', height = '1em', circle = false }: Props = $props();
</script>

<span
	class="skeleton"
	class:circle
	style:width={circle ? height : width}
	style:height
	aria-hidden="true"
></span>

<style>
	/* It shows only once a wait lasts, so content read at once never flashes a placeholder. */
	.skeleton {
		display: inline-block;
		flex: none;
		max-width: 100%;
		border-radius: var(--radius-sm);
		background: var(--surface-3);
		vertical-align: middle;
		animation:
			wait var(--dur),
			pulse var(--dur-loop) var(--ease-in-out) var(--dur) infinite alternate;
	}

	.circle {
		border-radius: 50%;
	}

	@keyframes wait {
		from,
		to {
			visibility: hidden;
		}
	}

	@keyframes pulse {
		to {
			opacity: 0.45;
		}
	}
</style>
