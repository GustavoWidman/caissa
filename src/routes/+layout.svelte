<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { on } from 'svelte/events';
	import { prefersReducedMotion } from 'svelte/motion';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import ShortcutsSheet from '#lib/keys/ShortcutsSheet.svelte';
	import { unlockAudioOnGesture } from '#lib/sound/index.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Logo from '#lib/ui/Logo.svelte';
	import type { IconName } from '#lib/ui/icons.ts';

	let { children } = $props();

	const NAV: readonly {
		href: string;
		/** Route ids that light this item up. */
		routes: readonly string[];
		label: string;
		icon: IconName;
		rail: boolean;
	}[] = [
		{ href: resolve('/'), routes: ['/'], label: 'Home', icon: 'home', rail: false },
		{ href: resolve('/play'), routes: ['/play'], label: 'Play', icon: 'pawn', rail: true },
		{
			href: resolve('/analysis'),
			routes: ['/analysis'],
			label: 'Analysis',
			icon: 'analysis',
			rail: true
		},
		{
			href: resolve('/games'),
			routes: ['/games', '/review'],
			label: 'Games',
			icon: 'games',
			rail: true
		},
		{
			href: resolve('/settings'),
			routes: ['/settings'],
			label: 'Settings',
			icon: 'settings',
			rail: true
		}
	];

	/** Screens pushed over a tab, which take the whole phone screen under a nav bar of their own. */
	const PUSHED: readonly string[] = ['/play/[id]', '/review/[id]'];

	const home = resolve('/');
	const pushed = $derived(PUSHED.includes(page.route.id ?? ''));
	const isCurrent = (routes: readonly string[]) => {
		const id = page.route.id ?? '';
		return routes.some((r) => id === r || (r !== '/' && id.startsWith(`${r}/`)));
	};

	/** A tap on the tab of the screen already at its root scrolls it back to the top. */
	function retap(event: MouseEvent, href: string) {
		if (page.url.pathname !== href || page.url.search) return;
		event.preventDefault();
		window.scrollTo({ top: 0, behavior: prefersReducedMotion.current ? 'instant' : 'smooth' });
	}

	$effect(() => {
		const { theme } = settings.current;
		const root = document.documentElement;
		if (theme === 'system') delete root.dataset.theme;
		else root.dataset.theme = theme;
		const meta = document.querySelector('meta[name="theme-color"]');
		meta?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
	});

	onMount(unlockAudioOnGesture);
	// WebKit on iOS applies :active on touch only while a touchstart listener exists.
	onMount(() => on(document, 'touchstart', () => undefined, { passive: true }));
</script>

<div class="shell" class:pushed>
	<!--
		iOS 26 blurs the top of a home screen app's screen, under the status bar and about 40pt
		below it, unless a fixed box with a plain background spans the top edge. It then tints
		the status bar with that colour instead. A pushed screen's nav bar does the same on a phone.
	-->
	<div class="status-band" aria-hidden="true"></div>

	<nav class="rail" aria-label="Main">
		<a class="brand" href={home} aria-label="caissa home"><Logo size={28} /></a>
		<ul>
			{#each NAV.filter((n) => n.rail) as item (item.href)}
				<li>
					<a
						href={item.href}
						class="rail-link"
						aria-current={isCurrent(item.routes) ? 'page' : undefined}
						title={item.label}
					>
						<Icon name={item.icon} />
						<span class="rail-label">{item.label}</span>
					</a>
				</li>
			{/each}
		</ul>
	</nav>

	<main class="content">
		{@render children()}
	</main>

	<nav class="tabbar" aria-label="Main">
		{#each NAV as item (item.href)}
			<a
				href={item.href}
				class="tab"
				aria-current={isCurrent(item.routes) ? 'page' : undefined}
				onclick={(event) => retap(event, item.href)}
			>
				<Icon name={item.icon} />
				<span>{item.label}</span>
			</a>
		{/each}
	</nav>
</div>

<ShortcutsSheet />

<style>
	.shell {
		min-height: var(--app-height);
	}

	.content {
		min-width: 0;
		padding-bottom: calc(var(--tabbar-height) + var(--safe-bottom));
	}

	.status-band {
		position: fixed;
		inset: 0 0 auto 0;
		z-index: 50;
		height: var(--status-bar);
		background-color: var(--bg);
	}

	.rail {
		display: none;
	}

	.tabbar {
		position: fixed;
		inset: auto 0 0 0;
		z-index: 50;
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		height: calc(var(--tabbar-height) + var(--safe-bottom));
		padding: 0 env(safe-area-inset-right, 0px) var(--safe-bottom) env(safe-area-inset-left, 0px);
		background: var(--surface);
		border-top: 1px solid var(--border);
	}

	.tab {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		min-width: 0;
		color: var(--text-faint);
		text-decoration: none;
		font-size: var(--text-xs);
		font-weight: 600;
		transition:
			color var(--dur-fast) var(--ease),
			opacity var(--dur) var(--ease);
	}

	.tab[aria-current='page'] {
		color: var(--text);
	}

	.tab[aria-current='page'] :global(.icon) {
		color: var(--primary);
	}

	@media (max-width: 759px) {
		.pushed .content {
			padding-bottom: 0;
		}

		.pushed .status-band,
		.pushed .tabbar {
			display: none;
		}
	}

	@media (min-width: 760px) {
		.shell {
			display: grid;
			grid-template-columns: 64px minmax(0, 1fr);
		}

		.content {
			padding-bottom: 0;
		}

		.tabbar {
			display: none;
		}

		.rail {
			position: sticky;
			top: 0;
			height: var(--app-height);
			display: flex;
			flex-direction: column;
			gap: var(--space-4);
			padding: var(--space-4) var(--space-2);
			background: var(--surface);
			border-right: 1px solid var(--border);
		}

		.brand {
			display: flex;
			justify-content: center;
			height: 2.5rem;
			align-items: center;
			text-decoration: none;
		}

		.brand :global(.wordmark) {
			display: none;
		}

		ul {
			display: flex;
			flex-direction: column;
			gap: 2px;
			margin: 0;
			padding: 0;
			list-style: none;
		}

		.rail-link {
			display: flex;
			align-items: center;
			justify-content: center;
			gap: var(--space-3);
			height: 2.25rem;
			padding: 0 var(--space-3);
			border-radius: var(--radius-md);
			color: var(--text-muted);
			text-decoration: none;
			font-size: var(--text-md);
			font-weight: 600;
			transition:
				background-color var(--dur-fast) var(--ease),
				color var(--dur-fast) var(--ease);
		}

		@media (hover: hover) {
			.rail-link:hover {
				background: var(--surface-2);
				color: var(--text);
			}
		}

		.rail-link[aria-current='page'] {
			background: var(--surface-3);
			color: var(--text);
		}

		.rail-link[aria-current='page'] :global(.icon) {
			color: var(--primary);
		}

		.rail-label {
			display: none;
		}
	}

	@media (min-width: 1024px) {
		.shell {
			grid-template-columns: var(--rail-width) minmax(0, 1fr);
		}

		.rail {
			padding-inline: var(--space-3);
		}

		.brand {
			justify-content: flex-start;
			padding-left: var(--space-3);
		}

		.brand :global(.wordmark) {
			display: inline;
		}

		.rail-link {
			justify-content: flex-start;
		}

		.rail-label {
			display: inline;
		}
	}
</style>
