<script lang="ts">
	interface Props {
		size?: number;
		wordmark?: boolean;
	}

	let { size = 32, wordmark = true }: Props = $props();
</script>

<span class="logo" style:--size="{size}px">
	<svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
		<rect class="tile" width="32" height="32" rx="6" />
		<g class="mark">
			<circle cx="16" cy="10.2" r="4.4" />
			<path d="M11.8 25.5c.4-4.6 1.9-7.9 4.2-9.6 2.3 1.7 3.8 5 4.2 9.6Z" />
			<rect x="9.5" y="24.2" width="13" height="2.6" rx="1.3" />
		</g>
	</svg>
	{#if wordmark}<span class="wordmark">caissa</span>{/if}
</span>

<style>
	.logo {
		display: inline-flex;
		align-items: center;
		gap: calc(var(--size) * 0.3);
	}

	svg {
		flex: none;
	}

	.tile {
		fill: var(--primary);
	}

	.mark {
		fill: var(--on-primary);
	}

	.wordmark {
		font-family: var(--font-display);
		font-size: calc(var(--size) * 0.72);
		font-weight: var(--weight-heavy);
		letter-spacing: -0.03em;
		line-height: var(--leading-none);
		color: var(--text-strong);
	}
</style>
