/** The app's sections: a phone's tabs and the links of a desktop's sidebar. */
export type Tab = 'home' | 'puzzles' | 'analysis' | 'more';

export interface Screen {
	/** The route the screen shows as. Moving between two routes of one screen does not animate. */
	readonly route: string;
	/** `route`, and the step within it, if any. Moving between two of one key does not animate. */
	readonly key: string;
	readonly tab: Tab;
	/** 0 for a tab's own screen, and one more for each screen pushed over it. */
	readonly depth: number;
	/** Whether the screen keeps a phone's foot for controls of its own, away from the update bar. */
	readonly foot: boolean;
	/** Whether this is a step pushed within the route, as the options after picking a bot. */
	readonly step: boolean;
	/**
	 * The path of a route that shows one of many, as a game, a review or a room, or null. Two
	 * of one route are two screens.
	 */
	readonly page: string | null;
	/**
	 * The keys of the screens this one opens over, its parents: none for a tab's own screen, the
	 * screen itself for a step within it.
	 */
	readonly up: readonly string[];
}

type Entry = Omit<Screen, 'route' | 'key' | 'step' | 'page'> & { readonly as?: string };

const root = (tab: Tab, foot = false): Entry => ({ tab, depth: 0, foot, up: [] });
const over = (tab: Tab, depth: number, ...up: string[]): Entry => ({ tab, depth, foot: true, up });

/** Every screen by its route id. */
const SCREENS: Readonly<Record<string, Entry>> = {
	'/': root('home', true),
	'/play': over('home', 1, '/'),
	'/play/[id]': over('home', 2, '/play'),
	// Opens a new room and hands over to its lobby at once.
	'/friend': { ...over('home', 2, '/play'), as: '/p/[room]' },
	'/p/[room]': over('home', 2, '/play'),
	'/games': over('home', 1, '/'),
	'/review/[id]': over('home', 2, '/play/[id]', '/games'),
	'/puzzles': root('puzzles'),
	'/puzzles/solve': over('puzzles', 1, '/puzzles'),
	'/puzzles/analysis': over('puzzles', 2, '/puzzles/solve'),
	'/analysis': root('analysis', true),
	'/more': root('more'),
	'/settings': root('more'),
	'/more/appearance': over('more', 1, '/more'),
	'/more/gameplay': over('more', 1, '/more'),
	'/more/assists': over('more', 1, '/more'),
	'/more/profile': over('more', 1, '/more'),
	'/more/data': over('more', 1, '/more'),
	'/more/about': over('more', 1, '/more'),
	'/account': over('more', 1, '/more'),
	'/account/link': over('more', 2, '/account'),
	'/account/code': over('more', 2, '/account'),
	'/account/conflicts': over('more', 2, '/account')
};

/** Each route id with the pattern of the paths it shows, a `[param]` standing for one segment. */
const PATHS = Object.keys(SCREENS).map(
	(id) => [id, new RegExp(`^${id.replace(/\[\w+\]/g, '[^/]+')}/?$`)] as const
);

/** The route id that shows `pathname`, or null for a path no screen shows. */
export function routeOf(pathname: string): string | null {
	return PATHS.find(([, path]) => path.test(pathname))?.[0] ?? null;
}

/**
 * The screen a route shows. A `step` in the query is a step pushed within the screen, as the
 * options after picking a bot, one deeper than the screen.
 */
export function screenOf(
	route: string | null | undefined,
	url?: { readonly pathname: string; readonly searchParams: { has(name: string): boolean } }
): Screen {
	const id = route ?? '';
	const { as, ...entry } = SCREENS[id] ?? root('home');
	const step = url?.searchParams.has('step') ?? false;
	const shown = as ?? id;
	return {
		...entry,
		route: shown,
		key: step ? `${shown}+step` : shown,
		step,
		depth: entry.depth + (step ? 1 : 0),
		page: id.includes('[') && !as ? (url?.pathname ?? null) : null,
		up: step ? [shown] : entry.up
	};
}

/**
 * A move from one screen to another: to another section (a tab, or a link of the sidebar), a
 * screen pushed over the one before or popped back off it, a step within one screen forward
 * or back, or one screen of a route swapped for another of it, as a rematch's new game.
 */
export type Move = 'section' | 'push' | 'pop' | 'step' | 'step-back' | 'swap';

/**
 * The move between two screens, or `null` between two routes of one screen. `back` says the
 * browser went back through its history, which decides between two screens of one depth.
 */
export function moveOf(from: Screen, to: Screen, back: boolean): Move | null {
	if (from.key === to.key) return from.page && to.page && from.page !== to.page ? 'swap' : null;
	if (from.tab !== to.tab || (from.depth === 0 && to.depth === 0)) return 'section';
	if (from.route === to.route) return to.step ? 'step' : 'step-back';
	if (to.depth !== from.depth) return to.depth > from.depth ? 'push' : 'pop';
	return back ? 'pop' : 'push';
}

/**
 * How the screen changes on each move, on a phone and on a wider screen, named as the root's
 * `data-navigation` while the view transition runs (src/app.css draws each).
 *
 * - `fade`: the screens cross-fade in place, over `--dur-fast`. The bars, the same on both,
 *   stay as they are.
 * - `slide`, `slide-back`: the new screen slides in from the right edge over the old one, which
 *   drifts left, and back the other way, over `--dur-slow`. Each screen's bars travel with it.
 * - `shift`, `shift-back`: the new screen fades in from a little to the right, and back the
 *   other way, over `--dur`. The sidebar, and a board in the same place on both screens, stay.
 */
export const SCREEN_MOTION = {
	phone: {
		section: 'fade',
		push: 'slide',
		pop: 'slide-back',
		step: 'slide',
		'step-back': 'slide-back',
		swap: 'fade'
	},
	desktop: {
		section: 'fade',
		push: 'shift',
		pop: 'shift-back',
		step: 'shift',
		'step-back': 'shift-back',
		swap: 'fade'
	}
} as const satisfies Record<'phone' | 'desktop', Record<Move, string>>;

export type Motion = (typeof SCREEN_MOTION)[keyof typeof SCREEN_MOTION][Move];
