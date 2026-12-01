export type BotId = string & { readonly __brand: 'BotId' };

export interface Bot {
	readonly id: BotId;
	readonly name: string;
	/** Estimated strength on the app's rating scale. */
	readonly rating: number;
	readonly blurb: string;
	/** Avatar colour as an OKLCH hue, 0 to 360. */
	readonly hue: number;
	readonly lines: {
		readonly greet: string;
		readonly win: string;
		readonly lose: string;
		readonly draw: string;
	};
}

const bot = (b: Omit<Bot, 'id'> & { id: string }): Bot => ({ ...b, id: b.id as BotId });

/** Weakest first. Each bot's playing style lives in styles.ts under the same id. */
export const BOTS: readonly Bot[] = [
	bot({
		id: 'pip',
		name: 'Pip',
		rating: 250,
		blurb: 'Knows how the pieces move. Usually.',
		hue: 95,
		lines: {
			greet: 'Hi! Which one is the horse again?',
			win: 'Wait, I won? Can we play again?',
			lose: 'That was fun! You are really good.',
			draw: 'Nobody won? Okay!'
		}
	}),
	bot({
		id: 'juniper',
		name: 'Juniper',
		rating: 400,
		blurb: 'Pushes pawns and hopes for the best.',
		hue: 140,
		lines: {
			greet: 'Pawns forward! That is my whole plan.',
			win: 'The pawns did it!',
			lose: 'My pawns needed more friends.',
			draw: 'A draw. The pawns are tired.'
		}
	}),
	bot({
		id: 'otto',
		name: 'Otto',
		rating: 600,
		blurb: 'Grabs anything you leave lying around.',
		hue: 30,
		lines: {
			greet: 'Leave a piece hanging. I dare you.',
			win: 'Free pieces taste the best.',
			lose: 'I took the bait, didn’t I.',
			draw: 'Nothing left to grab. Draw.'
		}
	}),
	bot({
		id: 'marisol',
		name: 'Marisol',
		rating: 800,
		blurb: 'Plays the opening by instinct and the endgame by luck.',
		hue: 330,
		lines: {
			greet: 'Let’s see where this goes.',
			win: 'Lucky endgame. I’ll take it.',
			lose: 'My instincts let me down there.',
			draw: 'Fair enough, a draw.'
		}
	}),
	bot({
		id: 'bram',
		name: 'Bram',
		rating: 1000,
		blurb: 'Solid club regular who still drops a piece now and then.',
		hue: 210,
		lines: {
			greet: 'Good luck, have fun.',
			win: 'Good game. Watch your loose pieces.',
			lose: 'Well played. I dropped one too many.',
			draw: 'Solid game. Draw it is.'
		}
	}),
	bot({
		id: 'noor',
		name: 'Noor',
		rating: 1200,
		blurb: 'Spots your forks. Sometimes misses her own.',
		hue: 270,
		lines: {
			greet: 'Keep your knights where I can see them.',
			win: 'Tactics decide games. Good one.',
			lose: 'You saw more than I did today.',
			draw: 'Balanced to the end.'
		}
	}),
	bot({
		id: 'felix',
		name: 'Felix',
		rating: 1400,
		blurb: 'Attacks first, asks questions later.',
		hue: 15,
		lines: {
			greet: 'I hope your king likes company.',
			win: 'The attack always gets there.',
			lose: 'Too many sacrifices. Worth it.',
			draw: 'Perpetual check. Not my style, but fine.'
		}
	}),
	bot({
		id: 'ingrid',
		name: 'Ingrid',
		rating: 1600,
		blurb: 'Patient, positional, and hard to beat.',
		hue: 180,
		lines: {
			greet: 'Take your time. I will.',
			win: 'Small advantages add up.',
			lose: 'Well squeezed. Good game.',
			draw: 'A fair result.'
		}
	}),
	bot({
		id: 'dante',
		name: 'Dante',
		rating: 1800,
		blurb: 'Sharp tactician who punishes loose pieces.',
		hue: 0,
		lines: {
			greet: 'Every loose piece is a gift.',
			win: 'Tactics never sleep.',
			lose: 'You calculated better. Respect.',
			draw: 'No gifts today. Draw.'
		}
	}),
	bot({
		id: 'wen',
		name: 'Wen',
		rating: 2000,
		blurb: 'Tournament player with a deep opening repertoire.',
		hue: 240,
		lines: {
			greet: 'I hope you prepared your openings.',
			win: 'Preparation pays off.',
			lose: 'You found something new. Impressive.',
			draw: 'Theory says draw.'
		}
	}),
	bot({
		id: 'sasha',
		name: 'Sasha',
		rating: 2200,
		blurb: 'Candidate master. Converts every advantage.',
		hue: 300,
		lines: {
			greet: 'One mistake is all I need.',
			win: 'Converted. Good game.',
			lose: 'That was a clean win. Well done.',
			draw: 'A hard-fought draw.'
		}
	}),
	bot({
		id: 'theo',
		name: 'Theo',
		rating: 2500,
		blurb: 'International master strength. Rarely blunders.',
		hue: 200,
		lines: {
			greet: 'Show me what you’ve got.',
			win: 'Precise play wins games.',
			lose: 'Outstanding. You earned that.',
			draw: 'A strong game from both sides.'
		}
	}),
	bot({
		id: 'vega',
		name: 'Vega',
		rating: 2800,
		blurb: 'Grandmaster precision. Bring your best.',
		hue: 50,
		lines: {
			greet: 'Let’s play a real game.',
			win: 'Accuracy decides.',
			lose: 'Remarkable. Very few beat me.',
			draw: 'A draw against me is a good result.'
		}
	}),
	bot({
		id: 'caissa',
		name: 'Caissa',
		rating: 3200,
		blurb: 'The engine at full strength.',
		hue: 260,
		lines: {
			greet: 'Good luck.',
			win: 'Checkmate is inevitable.',
			lose: 'Impossible. Well played.',
			draw: 'You held the draw. Impressive.'
		}
	})
];

export function botById(id: string): Bot | undefined {
	return BOTS.find((b) => b.id === id);
}
