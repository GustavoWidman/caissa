<script lang="ts" module>
	import type { FaceSpec } from '#lib/faces/render.ts';
	import type { IconName } from '#lib/ui/icons.ts';

	export interface NavItem {
		readonly href: string;
		readonly label: string;
		readonly icon: IconName;
		readonly current: boolean;
	}

	export interface You {
		readonly name: string;
		readonly face: FaceSpec;
	}
</script>

<script lang="ts">
	import Face from '#lib/faces/Face.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Logo from '#lib/ui/Logo.svelte';
	import ToolButton from '#lib/ui/ToolButton.svelte';

	interface Props {
		/** `full` is the wide sidebar; `rail` keeps icons with labels. */
		variant: 'full' | 'rail';
		home: string;
		play: string;
		/** Whether the screen is Play or a game, which Play leads to. */
		playing: boolean;
		/** Your name and face, which lead to your profile. */
		profile: string;
		nav: readonly NavItem[];
		you: You;
		/** Shown on the wide sidebar to narrow it, and on the rail to widen it again. */
		ontoggle: () => void;
	}

	let { variant, home, play, playing, profile, nav, you, ontoggle }: Props = $props();
</script>

{#if variant === 'full'}
	<nav class="full" aria-label="Main">
		<a class="brand" href={home} aria-label="caissa home"><Logo size={34} /></a>

		<span class="play-slot" class:current={playing}>
			<Button
				variant="primary"
				size="xl"
				href={play}
				icon="pawn"
				block
				aria-current={playing ? 'page' : undefined}
			>
				Play
			</Button>
		</span>

		<ul class="links">
			{#each nav as item (item.href)}
				<li>
					<a class="link" href={item.href} aria-current={item.current ? 'page' : undefined}>
						<Icon name={item.icon} size={24} fill={item.current} />
						{item.label}
					</a>
				</li>
			{/each}
		</ul>

		<footer class="foot">
			<a class="me" href={profile} title="Your name and face">
				<Face spec={you.face} size={32} />
				<span class="me-name">{you.name}</span>
			</a>
			<IconButton icon="collapse" label="Narrow the sidebar" size="sm" onclick={ontoggle} />
		</footer>
	</nav>
{:else}
	<nav class="rail" aria-label="Main">
		<a class="rail-brand" href={home} aria-label="caissa home">
			<Logo size={32} wordmark={false} />
		</a>
		<a
			class="play"
			class:current={playing}
			href={play}
			aria-label="Play"
			title="Play"
			aria-current={playing ? 'page' : undefined}
		>
			<Icon name="pawn" size={24} fill />
		</a>
		<ul class="rail-links">
			{#each nav as item (item.href)}
				<li>
					<ToolButton
						variant="rail"
						href={item.href}
						icon={item.icon}
						label={item.label}
						current={item.current}
					/>
				</li>
			{/each}
		</ul>
		<div class="rail-foot">
			<span class="widen">
				<IconButton icon="expand" label="Widen the sidebar" onclick={ontoggle} />
			</span>
			<a href={profile} aria-label="{you.name}: name and face" title="Your name and face">
				<Face spec={you.face} size={36} />
			</a>
		</div>
	</nav>
{/if}

<style>
	nav {
		position: sticky;
		top: 0;
		height: var(--app-height);
		display: flex;
		flex-direction: column;
		background: var(--surface);
		border-right: 1px solid var(--border);
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.full {
		gap: var(--space-4);
		padding: var(--space-5) var(--space-3) var(--space-4);
		overflow-y: auto;
		scrollbar-width: thin;
	}

	.brand {
		align-self: flex-start;
		padding: 0 var(--space-2) var(--space-1);
		text-decoration: none;
	}

	.links {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		margin-top: var(--space-1);
	}

	/* A section: its icon and name, bold, the current one lit on a raised pane. */
	.link {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		height: 3rem;
		padding: 0 var(--space-3);
		border-radius: var(--radius-md);
		color: var(--text-muted);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-bold);
		text-decoration: none;
		transition: var(--transition-control);
	}

	.link :global(.icon) {
		color: var(--text-faint);
		transition: var(--transition-control);
	}

	.link[aria-current='page'] {
		background: var(--current);
		color: var(--text-strong);
	}

	.link[aria-current='page'] :global(.icon) {
		color: var(--primary);
	}

	.foot {
		margin-top: auto;
		display: flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-3) var(--space-1) 0;
		border-top: 1px solid var(--border);
	}

	.me {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-1);
		border-radius: var(--radius-md);
		text-decoration: none;
		transition: var(--transition-control);
	}

	.me-name {
		min-width: 0;
		overflow: hidden;
		color: var(--text-strong);
		font-family: var(--font-display);
		font-weight: var(--weight-bold);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rail {
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-4) 0;
	}

	.rail-brand {
		display: flex;
		text-decoration: none;
	}

	/* Play on the rail: a raised key, as the wide sidebar's button. */
	.play {
		display: grid;
		place-items: center;
		width: 3.25rem;
		height: 3.25rem;
		border-radius: var(--radius-lg);
		background: var(--raised-primary);
		color: var(--on-primary);
		box-shadow: var(--raised-primary-shadow);
		transition: var(--transition-control);
	}

	.play:active {
		opacity: 1;
		background: var(--raised-primary-pressed);
		box-shadow: var(--raised-primary-shadow-pressed);
		transition-duration: var(--dur-instant);
	}

	/* Play is the current place: a ring around it, as around a picked picture. */
	.play-slot {
		display: flex;
		border-radius: var(--radius-md);
		transition: var(--transition-control);
	}

	.play-slot.current {
		box-shadow: var(--ring-selected-image);
	}

	.play.current {
		box-shadow: var(--raised-primary-shadow), var(--ring-selected-image);
	}

	.rail-links {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.rail-foot {
		margin-top: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-2);
	}

	.rail-foot a {
		display: block;
		border-radius: var(--radius-md);
	}

	.widen {
		display: none;
	}

	/* Widening only helps where the wide sidebar fits. */
	@media (min-width: 1200px) {
		.widen {
			display: contents;
		}
	}

	@media (hover: hover) {
		.link:hover,
		.me:hover {
			background: var(--hover);
			color: var(--text-strong);
		}

		.link:hover :global(.icon) {
			color: var(--text);
		}

		.link[aria-current='page']:hover :global(.icon) {
			color: var(--primary);
		}

		.play:hover {
			background: var(--raised-primary-hover);
			box-shadow: var(--raised-primary-shadow-hover);
		}
	}
</style>
