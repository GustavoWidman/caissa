/** The app's sections: a phone's tabs and the links of a desktop's sidebar. */
export type Tab = 'home' | 'puzzles' | 'analysis' | 'more';

export interface Screen {
	/** The route the screen shows as. Moving between two routes of one screen does not animate. */
	readonly key: string;
	readonly tab: Tab;
	/** 0 for a tab's own screen, and one more for each screen pushed over it. */
	readonly depth: number;
	/** Whether the screen keeps a phone's foot for controls of its own, away from the update bar. */
	readonly foot: boolean;
}

type Entry = Omit<Screen, 'key'> & { readonly as?: string };

const at = (tab: Tab, depth: number, foot = depth > 0): Entry => ({ tab, depth, foot });

/** Every screen by its route id. */
const SCREENS: Readonly<Record<string, Entry>> = {
	'/': at('home', 0, true),
	'/play': at('home', 1),
	'/play/[id]': at('home', 2),
	// Opens a new room and hands over to its lobby at once.
	'/friend': { ...at('home', 2), as: '/p/[room]' },
	'/p/[room]': at('home', 2),
	'/games': at('home', 1),
	'/review/[id]': at('home', 2),
	'/puzzles': at('puzzles', 0, true),
	'/puzzles/solve': at('puzzles', 1),
	'/analysis': at('analysis', 0, true),
	'/more': at('more', 0),
	'/settings': at('more', 0),
	'/more/appearance': at('more', 1),
	'/more/gameplay': at('more', 1),
	'/more/assists': at('more', 1),
	'/more/profile': at('more', 1),
	'/more/data': at('more', 1),
	'/more/about': at('more', 1),
	'/account': at('more', 1),
	'/account/link': at('more', 2),
	'/account/code': at('more', 2),
	'/account/conflicts': at('more', 2)
};

/**
 * The screen a route shows. A `step` in the query is a step pushed within the screen, as the
 * options after picking a bot, one deeper than the screen.
 */
export function screenOf(
	route: string | null | undefined,
	url?: { readonly searchParams: { has(name: string): boolean } }
): Screen {
	const id = route ?? '';
	const { as, ...entry } = SCREENS[id] ?? at('home', 0);
	const step = url?.searchParams.has('step') ? 1 : 0;
	return { ...entry, key: `${as ?? id}${step ? '+step' : ''}`, depth: entry.depth + step };
}
