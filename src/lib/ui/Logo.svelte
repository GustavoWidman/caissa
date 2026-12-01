<script lang="ts">
	interface Props {
		size?: number;
		wordmark?: boolean;
	}

	let { size = 32, wordmark = true }: Props = $props();
</script>

<span class="logo" style:--size="{size}px">
	<svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
		<defs>
			<linearGradient id="caissa-mark" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#86c452" />
				<stop offset="1" stop-color="#5a9a2f" />
			</linearGradient>
		</defs>
		<rect width="32" height="32" rx="8" fill="url(#caissa-mark)" />
		<path d="M0 26h32v-2H0z" fill="#000" opacity="0.12" />
		<circle cx="16" cy="10.2" r="4.4" fill="#fff" />
		<circle cx="18.1" cy="8.9" r="1.9" fill="#6aa83b" />
		<path d="M11.8 25.5c.4-4.6 1.9-7.9 4.2-9.6 2.3 1.7 3.8 5 4.2 9.6Z" fill="#fff" />
		<rect x="9.5" y="24.2" width="13" height="2.6" rx="1.3" fill="#fff" />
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
		filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.2));
	}

	.wordmark {
		font-size: calc(var(--size) * 0.72);
		font-weight: 800;
		letter-spacing: -0.035em;
		line-height: 1;
		color: var(--text);
	}
</style>
