<script lang="ts">
	import '../app.css';
	import { onMount, tick } from 'svelte';
	import { on } from 'svelte/events';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery } from 'svelte/reactivity';
	import { afterNavigate, beforeNavigate, onNavigate, type OnNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { loadPieceSet } from '#lib/board/themes.ts';
	import { ownFaceSpec } from '#lib/faces/own.ts';
	import ShortcutsSheet from '#lib/keys/ShortcutsSheet.svelte';
	import { followLinks, journeyUnderWay } from '#lib/shell/navigate.ts';
	import {
		SCREEN_MOTION,
		moveOf,
		routeOf,
		screenOf,
		type Motion,
		type Tab
	} from '#lib/shell/screens.ts';
	import { swipeMotion, watchSwipeBack } from '#lib/shell/swipe.ts';
	import Sidebar, { type NavItem } from '#lib/shell/Sidebar.svelte';
	import UpdateBar from '#lib/shell/UpdateBar.svelte';
	import { update } from '#lib/shell/update.svelte.ts';
	import { unlockAudioOnGesture } from '#lib/sound/index.ts';
	import { writeLocal } from '#lib/local.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { watchKeyboard } from '#lib/ui/keyboard.ts';
	import { watchHeldButtons } from '#lib/ui/repeat.ts';
	import type { IconName } from '#lib/ui/icons.ts';
	import { library } from './library.svelte.ts';
	import { getStore } from './store.ts';

	let { children } = $props();

	/** The tabs of a phone and the sidebar's links, each to the root screen of its section. */
	const TABS: readonly { tab: Tab; href: string; label: string; icon: IconName }[] = [
		{ tab: 'home', href: resolve('/'), label: 'Home', icon: 'home' },
		{ tab: 'puzzles', href: resolve('/puzzles'), label: 'Puzzles', icon: 'puzzle' },
		{ tab: 'analysis', href: resolve('/analysis'), label: 'Analysis', icon: 'analysis' },
		{ tab: 'more', href: resolve('/more'), label: 'More', icon: 'more' }
	];

	const screen = $derived(screenOf(page.route.id, page.url));
	/** A screen pushed over a tab, which takes the whole phone screen under a nav bar of its own. */
	const pushed = $derived(screen.depth > 0);
	const phone = new MediaQuery('(max-width: 759px)');
	/** Play and a game started from it, where the sidebar's Play button is the current place. */
	const playing = $derived(['/play', '/play/[id]', '/p/[room]'].includes(screen.route));
	const nav = $derived<NavItem[]>(
		TABS.map((t) => ({ ...t, current: !playing && t.tab === screen.tab }))
	);

	/** A tap on the tab of the screen already at its root scrolls it back to the top. */
	function retap(event: MouseEvent, href: string) {
		if (page.url.pathname !== href || page.url.search) return;
		event.preventDefault();
		window.scrollTo({ top: 0, behavior: prefersReducedMotion.current ? 'instant' : 'smooth' });
	}

	/**
	 * How far each tab's root screen was scrolled when the person left it, by its path. A step
	 * back through history restores its position on its own; a return through the tab bar or
	 * the sidebar finds it here.
	 */
	const scrolled = new Map<string, number>();
	beforeNavigate(({ from }) => {
		if (from && screenOf(from.route.id, from.url).depth === 0)
			scrolled.set(from.url.pathname, window.scrollY);
	});

	// Every link goes through the app's trail of screens, which loads a build waiting to take over.
	followLinks();
	afterNavigate(({ to, type }) => {
		if (type !== 'link' && type !== 'goto') return;
		if (!to || screenOf(to.route.id, to.url).depth > 0) return;
		const top = scrolled.get(to.url.pathname);
		if (top) scrollBack(top);
	});

	/** Scrolls to `top`, over the next few frames while the screen grows tall enough for it. */
	function scrollBack(top: number, frames = 20) {
		window.scrollTo(0, top);
		if (window.scrollY < top - 1 && frames > 0)
			requestAnimationFrame(() => scrollBack(top, frames - 1));
	}

	const systemDark = new MediaQuery('(prefers-color-scheme: dark)');
	/** Only the theme: a change to any other setting leaves the page's transitions running. */
	const theme = $derived(settings.current.theme);
	let recolourings = 0;

	/**
	 * Applies the theme, and follows the system's while the setting is `system`. The whole page
	 * changes colour in one frame: controls that fade their colour on hover or selection would
	 * otherwise fade into the new theme while the rest of the page, the board's surroundings
	 * and the browser's bar switched at once.
	 */
	$effect(() => {
		void systemDark.current;
		const root = document.documentElement;
		const recolouring = ++recolourings;
		root.dataset.recolouring = '';
		if (theme === 'system') delete root.dataset.theme;
		else root.dataset.theme = theme;
		// For the first frame of the next launch, which src/app.html paints before settings load.
		writeLocal('caissa.theme', theme === 'system' ? null : theme);
		// Reading a style applies the new colours now, while nothing transitions.
		const meta = document.querySelector('meta[name="theme-color"]');
		meta?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
		// Transitions come back once a frame has rendered in the new colours.
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				if (recolouring === recolourings) delete root.dataset.recolouring;
			})
		);
	});

	/**
	 * Loads the pieces ahead of any board, so a board that comes in with a step or a screen, as a
	 * review's moves or the puzzles, has its pieces in its first frame.
	 */
	$effect(() => void loadPieceSet(settings.current.pieces));

	/** Whether the browser animated the last step through history itself, as Safari does a swipe. */
	let animated = false;
	$effect(() => {
		const note = (event: PopStateEvent) => (animated = event.hasUAVisualTransition === true);
		// Ahead of the router's own listener, which starts the navigation.
		window.addEventListener('popstate', note, { capture: true });
		return () => window.removeEventListener('popstate', note, { capture: true });
	});

	/**
	 * Every move between screens runs a view transition, drawn as `SCREEN_MOTION` says for the
	 * move and the layout. A step the browser already animated itself, as Safari does a swipe
	 * back, and reduced motion, change the screen at once. A swipe back from the screen's edge
	 * slides on from where the finger left the screen (src/lib/shell/swipe.ts).
	 *
	 * The router puts a screen up once its transition is ready, even one that a newer navigation,
	 * such as a back gesture, overtook while it waited. So each navigation waits for the one before
	 * it to land, and the newest screen is the one left up.
	 *
	 * A move that goes back through the history and then on to a screen, as from a game's review
	 * to a tab, is one transition, from the screen it leaves to the one it lands on: the entry it
	 * passes through comes and goes under the picture of the first.
	 */
	let landed: Promise<void> = Promise.resolve();
	let running: ViewTransition | null = null;
	onNavigate((navigation) => {
		const before = landed;
		landed = navigation.complete.then(
			() => undefined,
			() => undefined
		);
		const journey = journeyUnderWay();
		if (journey?.started) return before;
		if (journey) journey.started = true;
		if (!document.startViewTransition) return before;
		const motion = swipeMotion() ?? motionOf(navigation, journey?.to);
		if (!motion) return before;
		const root = document.documentElement;
		root.dataset.navigation = motion;
		return new Promise((ready) => {
			const transition = document.startViewTransition(async () => {
				await before;
				ready();
				await navigation.complete;
				await journey?.done;
			});
			running = transition;
			// One that a newer transition skipped leaves the newer one's motion in place.
			void transition.finished.finally(() => {
				if (running === transition) delete root.dataset.navigation;
			});
		});
	});

	/**
	 * How the screen moves on a navigation, or on to `end` past it, or null to change it at once.
	 */
	function motionOf(navigation: OnNavigate, end?: URL): Motion | null {
		if (prefersReducedMotion.current || !navigation.from || !navigation.to) return null;
		if (navigation.type === 'popstate' && animated) return null;
		const move = moveOf(
			screenOf(navigation.from.route.id, navigation.from.url),
			end
				? screenOf(routeOf(end.pathname), end)
				: screenOf(navigation.to.route.id, navigation.to.url),
			!end && navigation.type === 'popstate' && (navigation.delta ?? 0) < 0
		);
		return move && SCREEN_MOTION[phone.current ? 'phone' : 'desktop'][move];
	}

	afterNavigate(() => void library.refresh());

	const you = $derived({
		name: settings.current.playerName,
		face: ownFaceSpec(settings.current.face)
	});

	/** Whether the person narrowed the sidebar to the rail, kept for the next launch. */
	let narrowed = $state(false);
	onMount(() => {
		narrowed = document.documentElement.dataset.sidebar === 'rail';
	});

	/**
	 * Narrows the sidebar to the rail, or widens it back. The sidebar eases to its new width while
	 * the screen beside it cross-fades, and a board keeps its place and grows or shrinks with it.
	 */
	function toggleSidebar() {
		const root = document.documentElement;
		const toggle = () => {
			narrowed = !narrowed;
			if (narrowed) root.dataset.sidebar = 'rail';
			else delete root.dataset.sidebar;
			writeLocal('caissa.sidebar', narrowed ? 'rail' : null);
		};
		if (!document.startViewTransition || prefersReducedMotion.current || root.dataset.navigation)
			return toggle();
		root.dataset.navigation = 'sidebar';
		const transition = document.startViewTransition(async () => {
			toggle();
			await tick();
		});
		running = transition;
		void transition.finished.finally(() => {
			if (running === transition) delete root.dataset.navigation;
		});
	}

	onMount(() => update.watch());

	// Sync loads after the first screen, which it never holds up.
	onMount(() => {
		const stops: (() => void)[] = [];
		let gone = false;
		void Promise.all([getStore(), import('#lib/sync/session.svelte.ts')]).then(
			([store, { session }]) => {
				if (store && !gone) stops.push(session.start(store), library.watch(store));
			}
		);
		return () => {
			gone = true;
			for (const stop of stops) stop();
		};
	});

	onMount(unlockAudioOnGesture);
	onMount(watchSwipeBack);
	onMount(watchHeldButtons);
	onMount(watchKeyboard);
	// WebKit on iOS applies :active on touch only while a touchstart listener exists.
	onMount(() => on(document, 'touchstart', () => undefined, { passive: true }));
</script>

<div class="shell" class:pushed>
	<!--
		iOS blurs the top of a home screen app's screen, under the status bar and about 40pt below
		it, unless a fixed box with a plain background spans the top edge. It then tints the
		opaque status bar with that colour instead. A pushed screen's nav bar does the same on a
		phone.
	-->
	<div class="status-band" aria-hidden="true"></div>

	{#each ['full', 'rail'] as const as variant (variant)}
		<div class="side side-{variant}">
			<Sidebar
				{variant}
				home={resolve('/')}
				play={resolve('/play')}
				{playing}
				profile={resolve('/more/profile')}
				{nav}
				{you}
				ontoggle={toggleSidebar}
			/>
		</div>
	{/each}

	<main class="content">
		{@render children()}
	</main>

	<nav class="tabbar" aria-label="Main">
		{#each nav as item (item.href)}
			<a
				href={item.href}
				class="tab"
				aria-current={item.current ? 'page' : undefined}
				onclick={(event) => retap(event, item.href)}
			>
				<span class="tab-icon"><Icon name={item.icon} size={26} fill={item.current} /></span>
				<span>{item.label}</span>
			</a>
		{/each}
	</nav>
</div>

{#if !(phone.current && screen.foot)}<UpdateBar />{/if}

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
		z-index: var(--z-chrome);
		height: var(--status-bar);
		background-color: var(--bg);
	}

	.side {
		display: none;
	}

	/*
	 * The sidebar's column again, on a box fixed to the screen that runs a screen's height past
	 * its top and bottom edges. A scroll pulled past either end of the page, as a trackpad or a
	 * finger rubber-bands it, moves the page and the sticky sidebar away from that edge, and
	 * the strip it uncovers lies outside the document, where only the page colour is painted.
	 * Whether the browser moves fixed boxes with the page while it bounces or holds them in
	 * place, this one keeps the column's colour and edge under the sidebar the whole way. It
	 * comes before the sidebar in the document, so the sidebar paints over it.
	 */
	.side::before {
		content: '';
		position: fixed;
		top: -100lvh;
		bottom: -100lvh;
		left: 0;
		width: var(--column);
		background: var(--surface);
		border-right: 1px solid var(--border);
	}

	/* The sidebar stays in place while the screen beside it changes. */
	:global(:root[data-navigation]) .side > :global(nav) {
		view-transition-name: sidebar;
	}

	.side-full {
		--column: var(--sidebar-width);
	}

	.side-rail {
		--column: var(--rail-width);
	}

	.tabbar {
		position: fixed;
		inset: auto 0 0 0;
		z-index: var(--z-chrome);
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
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
		gap: var(--space-half);
		min-width: 0;
		color: var(--text-faint);
		text-decoration: none;
		font-family: var(--font-display);
		font-size: var(--text-2xs);
		font-weight: var(--weight-heavy);
		transition: var(--transition-control);
	}

	.tab-icon {
		display: flex;
		transition: scale var(--dur-fast) var(--ease-out);
	}

	/* A press dims the tab and sinks its icon, in the frame it lands, and lets it back up after. */
	.tab:active .tab-icon {
		scale: 0.86;
		transition-duration: var(--dur-instant);
	}

	.tab[aria-current='page'] {
		color: var(--text-strong);
	}

	.tab[aria-current='page'] .tab-icon {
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
			grid-template-columns: var(--rail-width) minmax(0, 1fr);
		}

		.content {
			padding-bottom: 0;
		}

		.tabbar {
			display: none;
		}

		.side-rail {
			display: block;
		}
	}

	/* The wide sidebar fits from here, unless the person narrowed it to the rail. */
	@media (min-width: 1200px) {
		:global(:root:not([data-sidebar='rail'])) .shell {
			grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
		}

		:global(:root:not([data-sidebar='rail'])) .side-full {
			display: block;
		}

		:global(:root:not([data-sidebar='rail'])) .side-rail {
			display: none;
		}
	}
</style>
