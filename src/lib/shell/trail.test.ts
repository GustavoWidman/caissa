import { describe, expect, it } from 'vitest';
import { planTo, stepTo, type Plan, type Trail } from './trail.ts';

/** The trail after following the plan from `trail` to `href`. */
function follow(trail: Trail, href: string): Trail {
	const plan = planTo(trail, href);
	const landed = trail.slice(0, trail.length - plan.back);
	return plan.then ? stepTo(landed, plan.then, href) : landed;
}

/** The trail after following each href in turn from `trail`. */
const walk = (trail: Trail, ...hrefs: string[]) => hrefs.reduce(follow, trail);

const push: Plan = { back: 0, then: 'push' };
const replace: Plan = { back: 0, then: 'replace' };

describe('planTo', () => {
	it('pushes a screen opened over the one on show', () => {
		expect(planTo(['/'], '/play')).toEqual(push);
		expect(planTo(['/', '/play'], '/play?opponent=pip&step=options')).toEqual(push);
		expect(planTo(['/', '/play', '/play/a'], '/review/a')).toEqual(push);
		expect(planTo(['/puzzles', '/puzzles/solve'], '/puzzles/analysis?puzzle=x')).toEqual(push);
	});

	it('puts a game in place of the game on show, as a rematch', () => {
		expect(planTo(['/', '/play', '/play/a'], '/play/b')).toEqual(replace);
	});

	it('goes back to a screen already in the trail, as New bot to Play', () => {
		expect(planTo(['/', '/play?opponent=pip', '/play/a'], '/play')).toEqual({
			back: 1,
			then: null
		});
		expect(planTo(['/', '/play', '/play/a', '/review/a'], '/play')).toEqual({
			back: 2,
			then: null
		});
	});

	it('goes back to a screen of the same kind and takes its place', () => {
		expect(planTo(['/', '/play', '/play/a', '/review/a'], '/play/b')).toEqual({
			back: 1,
			then: 'replace'
		});
		expect(
			planTo(
				['/puzzles', '/puzzles/solve?puzzle=x', '/puzzles/analysis'],
				'/puzzles/solve?puzzle=y'
			)
		).toEqual({
			back: 1,
			then: 'replace'
		});
	});

	it('puts a game started from the options in their place, over Play', () => {
		expect(planTo(['/', '/play', '/play?opponent=pip&step=options'], '/play/a')).toEqual(replace);
	});

	it('goes back past a screen whose parent is further back, and takes the place after it', () => {
		expect(planTo(['/', '/play', '/play/a', '/review/a'], '/games')).toEqual({
			back: 2,
			then: 'replace'
		});
	});

	it('shows a tab from its own screen, with nothing of the tab it leaves', () => {
		expect(planTo(['/', '/play', '/play/a'], '/puzzles')).toEqual({ back: 2, then: 'replace' });
		expect(planTo(['/', '/play', '/play/a'], '/')).toEqual({ back: 2, then: null });
		expect(planTo(['/', '/games'], '/analysis?game=a&ply=3')).toEqual({ back: 1, then: 'replace' });
		expect(planTo(['/puzzles'], '/puzzles')).toEqual({ back: 0, then: null });
		expect(planTo(['/analysis?game=a'], '/analysis')).toEqual(replace);
	});

	it('leaves the screen on show alone, and changes its query in place', () => {
		expect(planTo(['/', '/play/a'], '/play/a')).toEqual({ back: 0, then: null });
		expect(planTo(['/', '/play?opponent=pip'], '/play?opponent=bram')).toEqual(replace);
	});

	it('pushes a screen whose parent is nowhere in the trail over the one it opens from', () => {
		expect(planTo(['/'], '/play/a')).toEqual(push);
		expect(planTo(['/', '/games'], '/review/a')).toEqual(push);
		expect(planTo(['/puzzles'], '/more/data')).toEqual(push);
		expect(planTo(['/'], '/nowhere')).toEqual(push);
	});
});

describe('a run of screens', () => {
	it('keeps Home, Play and the game through rematches and new bots', () => {
		const opened = walk(['/'], '/play', '/play?opponent=pip&step=options', '/play/a');
		expect(opened).toEqual(['/', '/play', '/play/a']);
		const played = walk(
			opened,
			'/play/b',
			'/play/c',
			'/play/d',
			'/play',
			'/play?opponent=pip&step=options',
			'/play/e'
		);
		expect(played).toEqual(['/', '/play', '/play/e']);
	});

	it('keeps the game a review and a rematch came from', () => {
		expect(walk(['/', '/play', '/play/a'], '/review/a', '/play/b')).toEqual([
			'/',
			'/play',
			'/play/b'
		]);
	});

	it('keeps a game opened from Home over Home, and New bot puts Play in its place', () => {
		expect(walk(['/'], '/play/a', '/play/b')).toEqual(['/', '/play/b']);
		expect(walk(['/'], '/play/a', '/play')).toEqual(['/', '/play']);
	});

	it('keeps Puzzles and the solver through analyses and the next puzzles', () => {
		const solving = ['/puzzles', '/puzzles/solve?puzzle=a'];
		expect(walk(solving, '/puzzles/analysis?puzzle=a', '/puzzles/solve?puzzle=a')).toEqual(solving);
		expect(walk(solving, '/puzzles/analysis?puzzle=a', '/puzzles')).toEqual(['/puzzles']);
	});

	it('starts afresh from a tab, from anywhere', () => {
		expect(walk(['/', '/play', '/play/a', '/review/a'], '/more', '/more/appearance')).toEqual([
			'/more',
			'/more/appearance'
		]);
	});
});
