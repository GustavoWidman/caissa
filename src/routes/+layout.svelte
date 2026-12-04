<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { on } from 'svelte/events';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery } from 'svelte/reactivity';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { BOTS } from '#lib/bots/roster.ts';
	import { replay, turnOf } from '#lib/chess/position.ts';
	import type { Fen, SquareName } from '#lib/chess/types.ts';
	import { ownFaceSpec, playerFace } from '#lib/faces/own.ts';
	import ShortcutsSheet from '#lib/keys/ShortcutsSheet.svelte';
	import Sidebar, { type NavItem, type OpenGame } from '#lib/shell/Sidebar.svelte';
	import { ratingTrend, rematches, unfinished } from '#lib/shell/summary.ts';
	import UpdateBar from '#lib/shell/UpdateBar.svelte';
	import { update } from '#lib/shell/update.svelte.ts';
	import { unlockAudioOnGesture } from '#lib/sound/index.ts';
	import { writeLocal } from '#lib/local.ts';
	import { playerRating } from '#lib/store/rating.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { summarize } from '#lib/ui/games.ts';
	import type { IconName } from '#lib/ui/icons.ts';
	import { library } from './library.svelte.ts';
	import { showing } from './p/showing.svelte.ts';
	import { rematchOf } from './play/rematch.ts';
	import { getStore } from './store.ts';

	let { children } = $props();

	const NAV: readonly {
		href: string;
		/** Route ids that light this item up. */
		routes: readonly string[];
		label: string;
		icon: IconName;
	}[] = [
		{ href: resolve('/'), routes: ['/'], label: 'Home', icon: 'home' },
		{ href: resolve('/play'), routes: ['/play'], label: 'Play', icon: 'pawn' },
		{ href: resolve('/puzzles'), routes: ['/puzzles'], label: 'Puzzles', icon: 'puzzle' },
		{ href: resolve('/analysis'), routes: ['/analysis'], label: 'Analysis', icon: 'analysis' },
		{ href: resolve('/games'), routes: ['/games', '/review'], label: 'Games', icon: 'games' },
		{ href: resolve('/settings'), routes: ['/settings'], label: 'Settings', icon: 'settings' }
	];

	/** Screens pushed over a tab, which take the whole phone screen under a nav bar of their own. */
	const PUSHED: readonly string[] = [
		'/play/[id]',
		'/review/[id]',
		'/p/[room]',
		'/account/code',
		'/account/link'
	];

	/** Screens that keep a phone's foot for their own controls, where the update bar stays away. */
	const OWN_FOOT: readonly string[] = [...PUSHED, '/analysis', '/puzzles'];

	const home = resolve('/');
	const pushed = $derived(PUSHED.includes(page.route.id ?? ''));
	const ownFoot = $derived(OWN_FOOT.includes(page.route.id ?? ''));
	const phone = new MediaQuery('(max-width: 759px)');
	const depth = (route: string | null | undefined) => (PUSHED.includes(route ?? '') ? 1 : 0);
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

	let recolourings = 0;

	/**
	 * Applies the theme, and follows the system's while the setting is `system`. The whole page
	 * changes colour in one frame: controls that fade their colour on hover or selection would
	 * otherwise fade into the new theme while the rest of the page, the board's surroundings
	 * and the browser's bar switched at once.
	 */
	$effect(() => {
		const { theme } = settings.current;
		void dark;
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

	/** Whether the browser animated the last step through history itself, as Safari does a swipe. */
	let animated = false;
	$effect(() => {
		const note = (event: PopStateEvent) => (animated = event.hasUAVisualTransition === true);
		// Ahead of the router's own listener, which starts the navigation.
		window.addEventListener('popstate', note, { capture: true });
		return () => window.removeEventListener('popstate', note, { capture: true });
	});

	/**
	 * On a phone, a pushed screen slides in from the right and slides back out on the way back,
	 * while the bars stay in place. A tab switch, a change within one screen, or a step the
	 * browser already animated is instant.
	 */
	onNavigate((navigation) => {
		const from = navigation.from?.route.id;
		const to = navigation.to?.route.id;
		if (!document.startViewTransition || prefersReducedMotion.current || !phone.current) return;
		if (!from || !to || from === to || (depth(from) === 0 && depth(to) === 0)) return;
		if (navigation.type === 'popstate' && animated) return;
		const back =
			depth(to) < depth(from) ||
			(depth(to) === depth(from) && navigation.type === 'popstate' && (navigation.delta ?? 0) < 0);
		const root = document.documentElement;
		root.dataset.navigation = back ? 'back' : 'forward';
		return new Promise((ready) => {
			const transition = document.startViewTransition(async () => {
				ready();
				await navigation.complete;
			});
			void transition.finished.finally(() => delete root.dataset.navigation);
		});
	});

	const games = $derived(library.games);
	afterNavigate(() => void library.refresh());

	/** The sidebar's links: the tab bar's, with Play as the bots and counts beside them. */
	const sideNav = $derived<NavItem[]>([
		{ href: home, label: 'Home', icon: 'home', current: isCurrent(['/']) },
		{
			href: resolve('/play'),
			label: 'Bots',
			icon: 'pawn',
			current: isCurrent(['/play']),
			count: BOTS.length
		},
		{
			href: resolve('/friend'),
			label: 'Play a friend',
			short: 'Friend',
			icon: 'link',
			current: isCurrent(['/friend', '/p'])
		},
		{
			href: resolve('/puzzles'),
			label: 'Puzzles',
			icon: 'puzzle',
			current: isCurrent(['/puzzles'])
		},
		{
			href: resolve('/analysis'),
			label: 'Analysis',
			icon: 'analysis',
			current: isCurrent(['/analysis'])
		},
		{
			href: resolve('/games'),
			label: 'Games',
			icon: 'games',
			current: isCurrent(['/games', '/review']),
			count: games?.length ?? null
		}
	]);

	const rating = $derived(games ? playerRating(games) : null);
	const trend = $derived(rating ? ratingTrend(rating, Date.now()) : null);
	const recent = $derived(rematches(games ?? []));

	/** The unfinished game, unless it is the one on screen. */
	const open = $derived.by((): OpenGame | null => {
		const game = games ? unfinished(games) : undefined;
		if (!game) return null;
		const row = summarize(game);
		const href = library.continueHref(game, row.href);
		if (page.url.pathname === href || showing.gameId === game.id) return null;
		const fen = replay(game.startFen, game.moves).at(-1) as Fen;
		const last = game.moves.at(-1);
		return {
			href,
			name: row.opponent.name,
			face: playerFace(row.opponent, settings.current.face),
			yourMove:
				game.white.kind === 'human' && game.black.kind === 'human' ? true : turnOf(fen) === row.you,
			fen,
			orientation: row.you,
			lastMove: last ? ([last.slice(0, 2), last.slice(2, 4)] as [SquareName, SquareName]) : null,
			moves: row.moves
		};
	});

	const you = $derived({
		name: settings.current.playerName,
		face: ownFaceSpec(settings.current.face),
		rating: rating && rating.games > 0 ? Math.round(rating.rating) : null
	});

	const systemDark = new MediaQuery('(prefers-color-scheme: dark)');
	const dark = $derived(
		settings.current.theme === 'system' ? systemDark.current : settings.current.theme === 'dark'
	);

	/** Whether the person narrowed the sidebar to the rail, kept for the next launch. */
	let narrowed = $state(false);
	onMount(() => {
		narrowed = document.documentElement.dataset.sidebar === 'rail';
	});

	function toggleSidebar() {
		narrowed = !narrowed;
		const root = document.documentElement;
		if (narrowed) root.dataset.sidebar = 'rail';
		else delete root.dataset.sidebar;
		writeLocal('caissa.sidebar', narrowed ? 'rail' : null);
	}

	let offline = $state(false);
	onMount(() => {
		void navigator.serviceWorker?.ready.then(() => (offline = true));
	});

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
				{home}
				newGame={resolve('/play')}
				settings={resolve('/settings')}
				nav={sideNav}
				{open}
				{trend}
				rematches={recent}
				onrematch={(r) => rematchOf(r.game)}
				{you}
				{offline}
				{dark}
				ontheme={() => settings.update({ theme: dark ? 'light' : 'dark' })}
				ontoggle={toggleSidebar}
			/>
		</div>
	{/each}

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

{#if !(phone.current && ownFoot)}<UpdateBar />{/if}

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
		view-transition-name: status-band;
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
		grid-template-columns: repeat(6, minmax(0, 1fr));
		height: calc(var(--tabbar-height) + var(--safe-bottom));
		padding: 0 env(safe-area-inset-right, 0px) var(--safe-bottom) env(safe-area-inset-left, 0px);
		background: var(--surface);
		border-top: 1px solid var(--border);
		view-transition-name: tabbar;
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
		font-weight: var(--weight-medium);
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
