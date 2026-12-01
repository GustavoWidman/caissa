<script lang="ts">
	interface Props {
		name: string;
		/** An OKLCH hue: draws a bot's tile with its initial. Without it, a face for a person. */
		hue?: number;
		size?: number;
	}

	let { name, hue, size = 40 }: Props = $props();

	const initial = $derived(name.trim().charAt(0).toUpperCase() || '?');
	const faceHue = $derived([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 40));
</script>

{#if hue !== undefined}
	<span class="avatar bot" style:--size="{size}px" style:--hue={hue} role="img" aria-label={name}>
		<span aria-hidden="true">{initial}</span>
	</span>
{:else}
	<span
		class="avatar person"
		style:--size="{size}px"
		style:--hue={faceHue}
		role="img"
		aria-label={name}
	>
		<svg viewBox="0 0 40 40" aria-hidden="true">
			<circle cx="20" cy="44" r="17" fill="oklch(0.62 0.09 var(--hue))" />
			<circle cx="20" cy="17" r="9" fill="oklch(0.86 0.05 70)" />
			<circle cx="16.8" cy="16.5" r="1.2" fill="#2b2622" />
			<circle cx="23.2" cy="16.5" r="1.2" fill="#2b2622" />
			<path
				d="M16.8 20.6q3.2 2.4 6.4 0"
				fill="none"
				stroke="#2b2622"
				stroke-width="1.3"
				stroke-linecap="round"
			/>
		</svg>
	</span>
{/if}

<style>
	.avatar {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: var(--size);
		height: var(--size);
		border-radius: calc(var(--size) * 0.22);
		overflow: hidden;
		user-select: none;
	}

	.bot {
		background:
			radial-gradient(circle at 30% 20%, oklch(0.82 0.13 var(--hue) / 0.9), transparent 60%),
			linear-gradient(150deg, oklch(0.66 0.15 var(--hue)), oklch(0.46 0.13 calc(var(--hue) + 25)));
		box-shadow: inset 0 -2px 0 rgb(0 0 0 / 0.18);
		color: #fff;
		font-weight: 800;
		font-size: calc(var(--size) * 0.48);
		line-height: 1;
		text-shadow: 0 1px 2px rgb(0 0 0 / 0.3);
	}

	.person {
		background: oklch(0.8 0.05 var(--hue));
	}

	.person svg {
		width: 100%;
		height: 100%;
	}
</style>
