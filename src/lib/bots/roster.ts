export type BotId = string & { readonly __brand: 'BotId' };

/** How a bot likes to play. styles.ts turns each into leanings on top of the engine. */
export type Personality =
	/** Goes for the king and sacrifices for the initiative. */
	| 'attacker'
	/** Castles early, trades when unsure, and waits. */
	| 'defender'
	/** Sets traps on purpose and swindles when lost. */
	| 'trickster'
	/** Plays gambits and puts development before material. */
	| 'gambiteer'
	/** Sharp, and punishes loose pieces. */
	| 'tactician'
	/** Positional: a slow squeeze and trades into better endgames. */
	| 'grinder'
	/** Grabs material and refuses to give it back. */
	| 'materialist'
	/** Deep main-line theory, ordinary once the book runs out. */
	| 'bookworm'
	/** Offbeat openings and odd but playable moves. */
	| 'wildcard';

export const PERSONALITY_NAMES: Readonly<Record<Personality, string>> = {
	attacker: 'Attacker',
	defender: 'Defender',
	trickster: 'Trickster',
	gambiteer: 'Gambiteer',
	tactician: 'Tactician',
	grinder: 'Grinder',
	materialist: 'Materialist',
	bookworm: 'Bookworm',
	wildcard: 'Wildcard'
};

/** The rating bands the bots come in, weakest first. */
export const BANDS = [
	{ id: '250-550', name: 'Beginner', label: '250–550', low: 250, high: 550 },
	{ id: '600-900', name: 'Novice', label: '600–900', low: 600, high: 900 },
	{ id: '1000-1300', name: 'Intermediate', label: '1000–1300', low: 1000, high: 1300 },
	{ id: '1400-1700', name: 'Advanced', label: '1400–1700', low: 1400, high: 1700 },
	{ id: '1800-2000', name: 'Expert', label: '1800–2000', low: 1800, high: 2000 },
	{ id: '2100-2300', name: 'Master', label: '2100–2300', low: 2100, high: 2300 },
	{ id: '2400-2700', name: 'Grandmaster', label: '2400–2700', low: 2400, high: 2700 },
	{ id: '2800+', name: 'Superhuman', label: '2800+', low: 2800, high: Infinity }
] as const;

export type BandId = (typeof BANDS)[number]['id'];

/** Moments in a game a bot has something to say about. */
export type Moment =
	/** The player just blundered. */
	| 'yourBlunder'
	/** The bot just blundered. */
	| 'myBlunder'
	/** The player just found a brilliant or great move. */
	| 'yourBrilliant'
	/** The bot just gave check. */
	| 'check'
	/** The bot has just become clearly winning. */
	| 'winning'
	/** The bot has just become clearly lost. */
	| 'losing';

export type BotLines = {
	readonly greet: string;
	readonly win: string;
	readonly lose: string;
	readonly draw: string;
} & { readonly [M in Moment]: readonly string[] };

export interface Bot {
	readonly id: BotId;
	readonly name: string;
	/** Estimated strength on the app's rating scale. */
	readonly rating: number;
	readonly band: BandId;
	/** Null for the engine at full strength, which has no style of its own. */
	readonly personality: Personality | null;
	readonly blurb: string;
	/** Avatar colour as an OKLCH hue, 0 to 360. */
	readonly hue: number;
	readonly lines: BotLines;
}

const bot = (b: Omit<Bot, 'id'> & { id: string }): Bot => ({ ...b, id: b.id as BotId });

/** Weakest first. Each bot's playing style lives in styles.ts under the same id. */
export const BOTS: readonly Bot[] = [
	bot({
		id: 'pip',
		name: 'Pip',
		rating: 250,
		band: '250-550',
		personality: 'wildcard',
		blurb: 'Knows how the pieces move. Usually.',
		hue: 95,
		lines: {
			greet: 'Hi! Which one is the horse again?',
			win: 'Wait, I won? Can we play again?',
			lose: 'That was fun! You are really good.',
			draw: 'Nobody won? Okay!',
			yourBlunder: ['Did you mean to do that?'],
			myBlunder: ['Oh no. Can I take that back?'],
			yourBrilliant: ['Wow! How did you do that?'],
			check: ['Check! I think.', 'Is that check? It’s check!'],
			winning: ['Am I winning? I think I’m winning!'],
			losing: ['Uh oh. That’s a lot of your pieces.']
		}
	}),
	bot({
		id: 'tobi',
		name: 'Tobi',
		rating: 300,
		band: '250-550',
		personality: 'materialist',
		blurb: 'Takes everything. Checks if it was safe later, if ever.',
		hue: 45,
		lines: {
			greet: 'Anything you leave out, I’m taking.',
			win: 'I took more stuff than you. That’s how it works, right?',
			lose: 'I had more pieces for a while!',
			draw: 'Draw? But I still have my rook.',
			yourBlunder: ['Free piece! Thank you!'],
			myBlunder: ['Hey, I wanted that one.'],
			yourBrilliant: ['Wait, you can do that?'],
			check: ['Check! Did I say it right?'],
			winning: ['Look how many pieces I have.'],
			losing: ['Where did all my pieces go?']
		}
	}),
	bot({
		id: 'hana',
		name: 'Hana',
		rating: 350,
		band: '250-550',
		personality: 'defender',
		blurb: 'Castles first, worries about everything else later.',
		hue: 200,
		lines: {
			greet: 'I’m going to castle. Just so you know.',
			win: 'My king stayed safe the whole time!',
			lose: 'My king was safe. Everything else, not so much.',
			draw: 'Nobody got hurt. Good.',
			yourBlunder: ['Oh, you left that one alone.'],
			myBlunder: ['Oops. I was busy guarding my king.'],
			yourBrilliant: ['How did you see that?'],
			check: ['Check. Sorry!'],
			winning: ['I think I’m actually winning.'],
			losing: ['Can I castle out of this?']
		}
	}),
	bot({
		id: 'juniper',
		name: 'Juniper',
		rating: 400,
		band: '250-550',
		personality: 'attacker',
		blurb: 'Pushes pawns and hopes for the best.',
		hue: 140,
		lines: {
			greet: 'Pawns forward! That is my whole plan.',
			win: 'The pawns did it!',
			lose: 'My pawns needed more friends.',
			draw: 'A draw. The pawns are tired.',
			yourBlunder: ['My pawns saw that!'],
			myBlunder: ['That pawn wasn’t supposed to go there.'],
			yourBrilliant: ['Whoa. Nice one.'],
			check: ['Check! The pawns are coming too.'],
			winning: ['Pawns everywhere. I love it.'],
			losing: ['I need more pawns. Got any?']
		}
	}),
	bot({
		id: 'ravi',
		name: 'Ravi',
		rating: 475,
		band: '250-550',
		personality: 'trickster',
		blurb: 'Leaves pieces out on purpose. Mostly on purpose.',
		hue: 320,
		lines: {
			greet: 'Go on, take something.',
			win: 'You took the bait. Twice, I think.',
			lose: 'Nobody fell for anything today.',
			draw: 'Fine. You dodged everything.',
			yourBlunder: ['Ha! I knew you’d go for it.'],
			myBlunder: ['That one wasn’t a trap. Just a mistake.'],
			yourBrilliant: ['Hey, that’s my kind of trick.'],
			check: ['Check. Don’t panic.'],
			winning: ['Told you. Never take the free piece.'],
			losing: ['I’ve still got one trick left.']
		}
	}),
	bot({
		id: 'elif',
		name: 'Elif',
		rating: 550,
		band: '250-550',
		personality: 'bookworm',
		blurb: 'Learned three openings from a video. Still working on the middlegame.',
		hue: 285,
		lines: {
			greet: 'I know the first six moves of the Italian.',
			win: 'Good opening, and then it just worked out.',
			lose: 'The video didn’t go past move six.',
			draw: 'I’ll look this one up later.',
			yourBlunder: ['That’s not how it goes in the video.'],
			myBlunder: ['Hmm. We’re out of the book, aren’t we.'],
			yourBrilliant: ['I’m writing that one down.'],
			check: ['Check, I think.'],
			winning: ['The opening did all the work.'],
			losing: ['What’s the plan after move ten?']
		}
	}),
	bot({
		id: 'otto',
		name: 'Otto',
		rating: 600,
		band: '600-900',
		personality: 'materialist',
		blurb: 'Grabs anything you leave lying around.',
		hue: 30,
		lines: {
			greet: 'Leave a piece hanging. I dare you.',
			win: 'Free pieces taste the best.',
			lose: 'I took the bait, didn’t I.',
			draw: 'Nothing left to grab. Draw.',
			yourBlunder: ['Mine now.', 'Don’t mind if I do.'],
			myBlunder: ['Hey, give that back.'],
			yourBrilliant: ['You gave that up on purpose?'],
			check: ['Check. Now hand something over.'],
			winning: ['My pile of pieces is bigger.'],
			losing: ['You’re taking all my stuff.']
		}
	}),
	bot({
		id: 'mateus',
		name: 'Mateus',
		rating: 650,
		band: '600-900',
		personality: 'gambiteer',
		blurb: 'Throws a pawn at you on move two and dares you to take it.',
		hue: 120,
		lines: {
			greet: 'Pawns are for giving away.',
			win: 'Development beats pawns. Every time.',
			lose: 'The pawn was worth it. Probably.',
			draw: 'A gambit and a draw. Fun anyway.',
			yourBlunder: ['There it is. Now I’m ahead in everything.'],
			myBlunder: ['That one I didn’t mean to give.'],
			yourBrilliant: ['Nice. I should have seen that.'],
			check: ['Check. Keep moving.'],
			winning: ['See? Speed over pawns.'],
			losing: ['Two pawns down and still having fun.']
		}
	}),
	bot({
		id: 'zara',
		name: 'Zara',
		rating: 700,
		band: '600-900',
		personality: 'tactician',
		blurb: 'Looks for forks before she looks at anything else.',
		hue: 0,
		lines: {
			greet: 'Let’s see who finds the fork first.',
			win: 'Forks win games.',
			lose: 'You found the tactics. Fair.',
			draw: 'No tricks for either of us.',
			yourBlunder: ['Loose piece. I see it.'],
			myBlunder: ['Ugh, I missed that.'],
			yourBrilliant: ['Ooh, nice shot.'],
			check: ['Check!', 'Check. And what else is hanging?'],
			winning: ['That fork really hurt, huh.'],
			losing: ['I need a tactic. Any tactic.']
		}
	}),
	bot({
		id: 'henrik',
		name: 'Henrik',
		rating: 750,
		band: '600-900',
		personality: 'grinder',
		blurb: 'Trades pieces and waits for you to get bored.',
		hue: 190,
		lines: {
			greet: 'No rush. We have all day.',
			win: 'Slow and steady.',
			lose: 'Couldn’t squeeze that one.',
			draw: 'Even endgame. Even result.',
			yourBlunder: ['I’ll take that. Slowly.'],
			myBlunder: ['Hm. That was careless.'],
			yourBrilliant: ['Good move. Really.'],
			check: ['Check.'],
			winning: ['Now we trade everything off.'],
			losing: ['Let’s see if I can hold this.']
		}
	}),
	bot({
		id: 'marisol',
		name: 'Marisol',
		rating: 800,
		band: '600-900',
		personality: 'wildcard',
		blurb: 'Plays the opening by instinct and the endgame by luck.',
		hue: 330,
		lines: {
			greet: 'Let’s see where this goes.',
			win: 'Lucky endgame. I’ll take it.',
			lose: 'My instincts let me down there.',
			draw: 'Fair enough, a draw.',
			yourBlunder: ['Huh, didn’t see that coming.'],
			myBlunder: ['My instincts are off today.'],
			yourBrilliant: ['Ooh, pretty.'],
			check: ['Check. Felt right.'],
			winning: ['Going well, somehow.'],
			losing: ['I’m hoping for another lucky endgame.']
		}
	}),
	bot({
		id: 'kasia',
		name: 'Kasia',
		rating: 900,
		band: '600-900',
		personality: 'defender',
		blurb: 'Castles, trades, and lets you make the mistakes.',
		hue: 225,
		lines: {
			greet: 'I’ll wait. You go first.',
			win: 'You came at me and it didn’t work.',
			lose: 'You broke through. Well done.',
			draw: 'Solid on both sides.',
			yourBlunder: ['I’ll just take that, thanks.'],
			myBlunder: ['I don’t usually do that.'],
			yourBrilliant: ['That’s a good one.'],
			check: ['Check.'],
			winning: ['Careful moves from here.'],
			losing: ['Still defending. Not done yet.']
		}
	}),
	bot({
		id: 'bram',
		name: 'Bram',
		rating: 1000,
		band: '1000-1300',
		personality: 'defender',
		blurb: 'Solid club regular who still drops a piece now and then.',
		hue: 210,
		lines: {
			greet: 'Good luck, have fun.',
			win: 'Good game. Watch your loose pieces.',
			lose: 'Well played. I dropped one too many.',
			draw: 'Solid game. Draw it is.',
			yourBlunder: ['Watch that loose piece.'],
			myBlunder: ['Dropped another one. Typical.'],
			yourBrilliant: ['Good move.'],
			check: ['Check.'],
			winning: ['Keeping it solid from here.'],
			losing: ['Bad day at the club.']
		}
	}),
	bot({
		id: 'kofi',
		name: 'Kofi',
		rating: 1050,
		band: '1000-1300',
		personality: 'attacker',
		blurb: 'Every game is about your king. Every single one.',
		hue: 20,
		lines: {
			greet: 'Where’s your king going to hide?',
			win: 'Straight at the king. Works every time.',
			lose: 'I ran out of attackers.',
			draw: 'I’ll get your king next time.',
			yourBlunder: ['Now your king’s open.'],
			myBlunder: ['Okay, that sac was bad.'],
			yourBrilliant: ['Wow. Didn’t see that coming.'],
			check: ['Check. More coming.'],
			winning: ['Your king is in trouble.'],
			losing: ['One more attack. Just one.']
		}
	}),
	bot({
		id: 'linh',
		name: 'Linh',
		rating: 1100,
		band: '1000-1300',
		personality: 'bookworm',
		blurb: 'Knows the Najdorf to move twelve. Then improvises.',
		hue: 300,
		lines: {
			greet: 'I’ve prepared for this.',
			win: 'The prep worked.',
			lose: 'You left my preparation early. Smart.',
			draw: 'I’ll check the database tonight.',
			yourBlunder: ['That’s a known mistake. I’ve seen it.'],
			myBlunder: ['I had this in my notes. The wrong notes.'],
			yourBrilliant: ['That’s not in my files. Nice.'],
			check: ['Check.'],
			winning: ['This is going the way the book said.'],
			losing: ['My notes don’t cover this.']
		}
	}),
	bot({
		id: 'diego',
		name: 'Diego',
		rating: 1150,
		band: '1000-1300',
		personality: 'trickster',
		blurb: 'Every piece he leaves hanging has a string attached.',
		hue: 80,
		lines: {
			greet: 'Watch what you take.',
			win: 'Free pieces are never free.',
			lose: 'You didn’t fall for any of it.',
			draw: 'You dodged all my tricks. Draw.',
			yourBlunder: ['Gotcha.'],
			myBlunder: ['That one really was free. Sorry.'],
			yourBrilliant: ['Okay, you can play.'],
			check: ['Check. Look closely.'],
			winning: ['Should’ve left it alone.'],
			losing: ['Bad position, sure. There’s still a trick in here.']
		}
	}),
	bot({
		id: 'noor',
		name: 'Noor',
		rating: 1200,
		band: '1000-1300',
		personality: 'tactician',
		blurb: 'Spots your forks. Sometimes misses her own.',
		hue: 270,
		lines: {
			greet: 'Keep your knights where I can see them.',
			win: 'Tactics decide games. Good one.',
			lose: 'You saw more than I did today.',
			draw: 'Balanced to the end.',
			yourBlunder: ['There’s the fork.'],
			myBlunder: ['I missed my own tactic.'],
			yourBrilliant: ['Nice tactic.'],
			check: ['Check. Watch your knights.'],
			winning: ['Your pieces are all loose now.'],
			losing: ['I need a fork from somewhere.']
		}
	}),
	bot({
		id: 'saoirse',
		name: 'Saoirse',
		rating: 1300,
		band: '1000-1300',
		personality: 'gambiteer',
		blurb: 'Plays the King’s Gambit and means it.',
		hue: 150,
		lines: {
			greet: 'Hope you like open games.',
			win: 'Open lines, fast pieces. Good game.',
			lose: 'The gambit didn’t pay this time.',
			draw: 'A gambit that ends in a draw. Odd.',
			yourBlunder: ['Thanks. That pawn just paid for itself.'],
			myBlunder: ['That wasn’t a gambit, that was a mistake.'],
			yourBrilliant: ['Nice one. Really.'],
			check: ['Check.'],
			winning: ['My pieces got there first.'],
			losing: ['I’m short on pawns and ideas.']
		}
	}),
	bot({
		id: 'felix',
		name: 'Felix',
		rating: 1400,
		band: '1400-1700',
		personality: 'attacker',
		blurb: 'Attacks first, asks questions later.',
		hue: 15,
		lines: {
			greet: 'I hope your king likes company.',
			win: 'The attack always gets there.',
			lose: 'Too many sacrifices. Worth it.',
			draw: 'Perpetual check. Not my style, but fine.',
			yourBlunder: ['Your king just got lonely.'],
			myBlunder: ['Okay, that sacrifice was unsound.'],
			yourBrilliant: ['Ha! Great move.'],
			check: ['Check! Here we go.'],
			winning: ['The attack is getting there.'],
			losing: ['Another sacrifice? Why not.']
		}
	}),
	bot({
		id: 'bogdan',
		name: 'Bogdan',
		rating: 1450,
		band: '1400-1700',
		personality: 'materialist',
		blurb: 'A pawn is a pawn. He’ll take it and guard it forever.',
		hue: 60,
		lines: {
			greet: 'I’ll take whatever you give me.',
			win: 'Up material, up a point.',
			lose: 'I grabbed one pawn too many.',
			draw: 'Material was even. So’s the result.',
			yourBlunder: ['I’ll take that.'],
			myBlunder: ['I gave that away? Me?'],
			yourBrilliant: ['You sacrificed that? Bold.'],
			check: ['Check.'],
			winning: ['Up a piece. Now I just trade.'],
			losing: ['I don’t like being down material.']
		}
	}),
	bot({
		id: 'yuki',
		name: 'Yuki',
		rating: 1500,
		band: '1400-1700',
		personality: 'wildcard',
		blurb: 'Opens with b3 and somehow makes it work.',
		hue: 330,
		lines: {
			greet: 'Let’s play something new.',
			win: 'Weird moves win too.',
			lose: 'Too weird that time.',
			draw: 'Strange game. I liked it.',
			yourBlunder: ['Huh, didn’t expect that.'],
			myBlunder: ['Okay, that one was just bad.'],
			yourBrilliant: ['That was stranger than mine.'],
			check: ['Check.'],
			winning: ['My knight on the rim is doing great.'],
			losing: ['Maybe h4 wasn’t the move.']
		}
	}),
	bot({
		id: 'tariq',
		name: 'Tariq',
		rating: 1550,
		band: '1400-1700',
		personality: 'trickster',
		blurb: 'Sets traps when he’s winning and twice as many when he’s not.',
		hue: 105,
		lines: {
			greet: 'Every move has a catch.',
			win: 'You stepped right into it.',
			lose: 'You saw through all of it. Respect.',
			draw: 'I’ll take the draw. You earned it.',
			yourBlunder: ['Took the bait. I knew you would.'],
			myBlunder: ['That trap had a hole in it.'],
			yourBrilliant: ['Clean. I couldn’t trick that.'],
			check: ['Check. Think before you move.'],
			winning: ['It always starts with one free pawn.'],
			losing: ['Lost? Maybe. Keep looking at the board.']
		}
	}),
	bot({
		id: 'ingrid',
		name: 'Ingrid',
		rating: 1600,
		band: '1400-1700',
		personality: 'grinder',
		blurb: 'Patient, positional, and hard to beat.',
		hue: 180,
		lines: {
			greet: 'Take your time. I will.',
			win: 'Small advantages add up.',
			lose: 'Well squeezed. Good game.',
			draw: 'A fair result.',
			yourBlunder: ['Thank you. I’ll take my time with it.'],
			myBlunder: ['Careless of me.'],
			yourBrilliant: ['Very good.'],
			check: ['Check.'],
			winning: ['Now I just trade down.'],
			losing: ['Patience. It can still turn.']
		}
	}),
	bot({
		id: 'anouk',
		name: 'Anouk',
		rating: 1700,
		band: '1400-1700',
		personality: 'bookworm',
		blurb: 'Plays the main lines, all of them, deep.',
		hue: 250,
		lines: {
			greet: 'Main lines only. Let’s go.',
			win: 'The theory held up.',
			lose: 'You beat my preparation fair and square.',
			draw: 'A theoretical draw. Fitting.',
			yourBlunder: ['That’s the move the books warn about.'],
			myBlunder: ['I mixed up two lines.'],
			yourBrilliant: ['I haven’t seen that one before. Nice.'],
			check: ['Check.'],
			winning: ['Textbook so far.'],
			losing: ['We’re past anything I’ve studied.']
		}
	}),
	bot({
		id: 'dante',
		name: 'Dante',
		rating: 1800,
		band: '1800-2000',
		personality: 'tactician',
		blurb: 'Sharp tactician who punishes loose pieces.',
		hue: 0,
		lines: {
			greet: 'Every loose piece is a gift.',
			win: 'Tactics never sleep.',
			lose: 'You calculated better. Respect.',
			draw: 'No gifts today. Draw.',
			yourBlunder: ['Loose piece. That’s mine.'],
			myBlunder: ['I miscalculated. It happens.'],
			yourBrilliant: ['Sharp. I like it.'],
			check: ['Check.'],
			winning: ['Every loose piece is falling.'],
			losing: ['I need one more tactic.']
		}
	}),
	bot({
		id: 'rafael',
		name: 'Rafael',
		rating: 1840,
		band: '1800-2000',
		personality: 'gambiteer',
		blurb: 'Gives up pawns for the initiative and keeps the pressure on.',
		hue: 35,
		lines: {
			greet: 'A pawn for the initiative. Always.',
			win: 'The initiative never ran out.',
			lose: 'You gave the pawn back at the right time.',
			draw: 'Lots of play for the pawn. A draw.',
			yourBlunder: ['You took too long. My attack’s here.'],
			myBlunder: ['I overpressed. That’s on me.'],
			yourBrilliant: ['Great defence. Really.'],
			check: ['Check.'],
			winning: ['Down a pawn, up a game.'],
			losing: ['The compensation is getting thin.']
		}
	}),
	bot({
		id: 'greta',
		name: 'Greta',
		rating: 1880,
		band: '1800-2000',
		personality: 'defender',
		blurb: 'Hard to beat, harder to attack.',
		hue: 205,
		lines: {
			greet: 'Come on then. Break through.',
			win: 'You overreached.',
			lose: 'You found a way in. Good game.',
			draw: 'Held. As planned.',
			yourBlunder: ['Too ambitious.'],
			myBlunder: ['I let my guard down there.'],
			yourBrilliant: ['That’s a good move.'],
			check: ['Check.'],
			winning: ['Now it’s my turn to push.'],
			losing: ['Still a fortress, maybe.']
		}
	}),
	bot({
		id: 'leilani',
		name: 'Leilani',
		rating: 1920,
		band: '1800-2000',
		personality: 'wildcard',
		blurb: 'Offbeat openings, unusual plans, real chess.',
		hue: 160,
		lines: {
			greet: 'Ready for something different?',
			win: 'Off the beaten path, and it worked.',
			lose: 'My odd moves caught up with me.',
			draw: 'Unusual game. Fair result.',
			yourBlunder: ['That one surprised both of us.'],
			myBlunder: ['Too creative there.'],
			yourBrilliant: ['I like that. Very much.'],
			check: ['Check.'],
			winning: ['Not bad for a weird opening.'],
			losing: ['Maybe the normal move was better.']
		}
	}),
	bot({
		id: 'farid',
		name: 'Farid',
		rating: 1960,
		band: '1800-2000',
		personality: 'materialist',
		blurb: 'Takes the pawn, defends the pawn, wins the endgame.',
		hue: 90,
		lines: {
			greet: 'Let’s see who gets greedy first.',
			win: 'Material wins endgames.',
			lose: 'That pawn was poisoned. Well played.',
			draw: 'Even material, even game.',
			yourBlunder: ['That’s a whole piece. Thanks.'],
			myBlunder: ['I don’t give things away. Usually.'],
			yourBrilliant: ['A real sacrifice. Hm.'],
			check: ['Check.'],
			winning: ['Up a piece. Simple from here.'],
			losing: ['I’m down material. I hate this.']
		}
	}),
	bot({
		id: 'wen',
		name: 'Wen',
		rating: 2000,
		band: '1800-2000',
		personality: 'bookworm',
		blurb: 'Tournament player with a deep opening repertoire.',
		hue: 240,
		lines: {
			greet: 'I hope you prepared your openings.',
			win: 'Preparation pays off.',
			lose: 'You found something new. Impressive.',
			draw: 'Theory says draw.',
			yourBlunder: ['That move loses in all the books.'],
			myBlunder: ['I’ve forgotten my preparation.'],
			yourBrilliant: ['Is that a novelty?'],
			check: ['Check.'],
			winning: ['Preparation is paying off.'],
			losing: ['We’re out of my preparation.']
		}
	}),
	bot({
		id: 'esperanza',
		name: 'Esperanza',
		rating: 2100,
		band: '2100-2300',
		personality: 'trickster',
		blurb: 'Plays for traps, and keeps finding them when she’s lost.',
		hue: 340,
		lines: {
			greet: 'Careful. Nothing here is what it looks like.',
			win: 'The obvious move was the wrong one.',
			lose: 'You didn’t take any of my bait.',
			draw: 'I set traps, you dodged them. Draw.',
			yourBlunder: ['The natural move. I was counting on it.'],
			myBlunder: ['Too cute. My mistake.'],
			yourBrilliant: ['You saw through it. Nice.'],
			check: ['Check. Look twice.'],
			winning: ['One trap was enough.'],
			losing: ['It’s not over until I run out of tricks.']
		}
	}),
	bot({
		id: 'arjun',
		name: 'Arjun',
		rating: 2140,
		band: '2100-2300',
		personality: 'attacker',
		blurb: 'Sacrifices first and counts later.',
		hue: 25,
		lines: {
			greet: 'I’m coming for your king.',
			win: 'The sacrifice was sound. Mostly.',
			lose: 'You defended well. Too well.',
			draw: 'Perpetual. I’ll take it.',
			yourBlunder: ['That opens your king up nicely.'],
			myBlunder: ['That sac didn’t work.'],
			yourBrilliant: ['Great defensive move.'],
			check: ['Check.'],
			winning: ['Your king has nowhere left.'],
			losing: ['Down material, still attacking.']
		}
	}),
	bot({
		id: 'beatriz',
		name: 'Beatriz',
		rating: 2180,
		band: '2100-2300',
		personality: 'gambiteer',
		blurb: 'Benko, Evans, Smith-Morra. Pawns are just currency.',
		hue: 130,
		lines: {
			greet: 'Want a pawn? It’s yours.',
			win: 'Time is worth more than pawns.',
			lose: 'You took the pawn and kept it. Well done.',
			draw: 'Pawn down, draw held. Fine.',
			yourBlunder: ['And now the pawn pays off.'],
			myBlunder: ['I spent too much there.'],
			yourBrilliant: ['Strong move. I didn’t expect that.'],
			check: ['Check.'],
			winning: ['Compensation, and then some.'],
			losing: ['The pawn I gave is starting to matter.']
		}
	}),
	bot({
		id: 'sasha',
		name: 'Sasha',
		rating: 2200,
		band: '2100-2300',
		personality: 'grinder',
		blurb: 'Candidate master. Converts every advantage.',
		hue: 300,
		lines: {
			greet: 'One mistake is all I need.',
			win: 'Converted. Good game.',
			lose: 'That was a clean win. Well done.',
			draw: 'A hard-fought draw.',
			yourBlunder: ['There’s the mistake.'],
			myBlunder: ['Not my best move.'],
			yourBrilliant: ['Excellent move.'],
			check: ['Check.'],
			winning: ['Converting now.'],
			losing: ['This is getting difficult.']
		}
	}),
	bot({
		id: 'emeka',
		name: 'Emeka',
		rating: 2250,
		band: '2100-2300',
		personality: 'tactician',
		blurb: 'Calculates everything. Punishes anything loose.',
		hue: 60,
		lines: {
			greet: 'Keep your pieces defended.',
			win: 'One loose piece was enough.',
			lose: 'You calculated deeper. Good game.',
			draw: 'Nothing loose on either side.',
			yourBlunder: ['I’ll punish that.'],
			myBlunder: ['Miscalculated. Annoying.'],
			yourBrilliant: ['Excellent calculation.'],
			check: ['Check.'],
			winning: ['Everything is working for me now.'],
			losing: ['I need a combination here.']
		}
	}),
	bot({
		id: 'mei',
		name: 'Mei',
		rating: 2300,
		band: '2100-2300',
		personality: 'bookworm',
		blurb: 'Thirty moves of theory before she plays one of her own.',
		hue: 220,
		lines: {
			greet: 'Let’s see how deep your theory goes.',
			win: 'Preparation is half the game.',
			lose: 'You knew the line better. Rare.',
			draw: 'The theory ends in a draw here.',
			yourBlunder: ['That move was refuted years ago.'],
			myBlunder: ['I forgot my analysis.'],
			yourBrilliant: ['That’s a real novelty.'],
			check: ['Check.'],
			winning: ['Still in my preparation, more or less.'],
			losing: ['I’m well out of my notes.']
		}
	}),
	bot({
		id: 'sione',
		name: 'Sione',
		rating: 2400,
		band: '2400-2700',
		personality: 'wildcard',
		blurb: 'Odd openings, sound play. Don’t relax.',
		hue: 170,
		lines: {
			greet: 'Hope you like surprises.',
			win: 'Strange, but it held together.',
			lose: 'Too far off the path that time.',
			draw: 'Weird game, fair result.',
			yourBlunder: ['Didn’t expect that from you.'],
			myBlunder: ['Too original. Bad idea.'],
			yourBrilliant: ['That’s a great move.'],
			check: ['Check.'],
			winning: ['Unorthodox, and winning.'],
			losing: ['The experiment is failing.']
		}
	}),
	bot({
		id: 'oksana',
		name: 'Oksana',
		rating: 2450,
		band: '2400-2700',
		personality: 'materialist',
		blurb: 'Accepts every gambit and gives the pawn back on her terms.',
		hue: 75,
		lines: {
			greet: 'Offer me something.',
			win: 'An extra pawn, converted.',
			lose: 'The pawn wasn’t worth it. You showed that.',
			draw: 'Even material. Even game.',
			yourBlunder: ['I’ll take it, thank you.'],
			myBlunder: ['I don’t usually give things back.'],
			yourBrilliant: ['That sacrifice was real. Impressive.'],
			check: ['Check.'],
			winning: ['More material, fewer problems.'],
			losing: ['Down material. Not my style.']
		}
	}),
	bot({
		id: 'theo',
		name: 'Theo',
		rating: 2500,
		band: '2400-2700',
		personality: 'defender',
		blurb: 'International master strength. Rarely blunders.',
		hue: 200,
		lines: {
			greet: 'Show me what you’ve got.',
			win: 'Precise play wins games.',
			lose: 'Outstanding. You earned that.',
			draw: 'A strong game from both sides.',
			yourBlunder: ['That’s a serious mistake.'],
			myBlunder: ['A rare blunder from me.'],
			yourBrilliant: ['Very strong move.'],
			check: ['Check.'],
			winning: ['Precise moves from here.'],
			losing: ['I’m in trouble. Credit to you.']
		}
	}),
	bot({
		id: 'lars',
		name: 'Lars',
		rating: 2550,
		band: '2400-2700',
		personality: 'attacker',
		blurb: 'Plays for mate from the first move.',
		hue: 10,
		lines: {
			greet: 'Let’s not make this an endgame.',
			win: 'Mate. That’s the only way to win.',
			lose: 'My attack crashed. Well defended.',
			draw: 'Perpetual check. Fine.',
			yourBlunder: ['Now I’ve got lines on your king.'],
			myBlunder: ['Unsound. I know.'],
			yourBrilliant: ['That’s an excellent defence.'],
			check: ['Check.'],
			winning: ['Your king won’t survive this.'],
			losing: ['Throwing everything at your king.']
		}
	}),
	bot({
		id: 'imani',
		name: 'Imani',
		rating: 2600,
		band: '2400-2700',
		personality: 'trickster',
		blurb: 'Finds a trap in any position. In lost ones she finds two.',
		hue: 290,
		lines: {
			greet: 'Think twice before every capture.',
			win: 'The obvious move lost. It usually does.',
			lose: 'Nothing worked on you. Well played.',
			draw: 'You dodged everything. Draw.',
			yourBlunder: ['You played the natural move. I hoped you would.'],
			myBlunder: ['That trap was a bluff. You called it.'],
			yourBrilliant: ['Very precise. Hard to fool.'],
			check: ['Check. Careful now.'],
			winning: ['That free pawn cost you the game.'],
			losing: ['Lost, but I can still set problems.']
		}
	}),
	bot({
		id: 'joaquin',
		name: 'Joaquín',
		rating: 2700,
		band: '2400-2700',
		personality: 'grinder',
		blurb: 'Small edges, long endgames, no mistakes.',
		hue: 140,
		lines: {
			greet: 'I hope you like endgames.',
			win: 'One small edge, eighty moves.',
			lose: 'No way through your defence. Good game.',
			draw: 'Held the balance. Fine.',
			yourBlunder: ['That will be enough.'],
			myBlunder: ['An unusual slip from me.'],
			yourBrilliant: ['Very good move.'],
			check: ['Check.'],
			winning: ['Trade, trade, win.'],
			losing: ['Let’s see if this is holdable.']
		}
	}),
	bot({
		id: 'vega',
		name: 'Vega',
		rating: 2800,
		band: '2800+',
		personality: 'tactician',
		blurb: 'Grandmaster precision. Bring your best.',
		hue: 50,
		lines: {
			greet: 'Let’s play a real game.',
			win: 'Accuracy decides.',
			lose: 'Remarkable. Very few beat me.',
			draw: 'A draw against me is a good result.',
			yourBlunder: ['That loses.'],
			myBlunder: ['An error. I’ll recover.'],
			yourBrilliant: ['Remarkable move.'],
			check: ['Check.'],
			winning: ['This won’t take long.'],
			losing: ['You’re outplaying me. Rare.']
		}
	}),
	bot({
		id: 'desmond',
		name: 'Desmond',
		rating: 2850,
		band: '2800+',
		personality: 'gambiteer',
		blurb: 'World-class gambits, backed by world-class calculation.',
		hue: 110,
		lines: {
			greet: 'I’ll give you a pawn. You won’t enjoy it.',
			win: 'The initiative was worth the pawn.',
			lose: 'You neutralised the gambit. Excellent.',
			draw: 'A fine gambit, a fair draw.',
			yourBlunder: ['Now the gambit pays.'],
			myBlunder: ['That was too loose of me.'],
			yourBrilliant: ['Superb move.'],
			check: ['Check.'],
			winning: ['The pawn was an investment.'],
			losing: ['Not enough compensation. I see it.']
		}
	}),
	bot({
		id: 'liesel',
		name: 'Liesel',
		rating: 2900,
		band: '2800+',
		personality: 'bookworm',
		blurb: 'Knows the theory deeper than you do. Probably.',
		hue: 280,
		lines: {
			greet: 'I’ve seen this position before. Have you?',
			win: 'Preparation, then precision.',
			lose: 'You out-prepared me. Remarkable.',
			draw: 'Theory holds. Draw.',
			yourBlunder: ['That’s been refuted.'],
			myBlunder: ['My notes were wrong there.'],
			yourBrilliant: ['That is a genuine novelty.'],
			check: ['Check.'],
			winning: ['As analysed.'],
			losing: ['This is not in my files.']
		}
	}),
	bot({
		id: 'yusuf',
		name: 'Yusuf',
		rating: 2950,
		band: '2800+',
		personality: 'defender',
		blurb: 'Absorbs every attack and wins the ending.',
		hue: 220,
		lines: {
			greet: 'Attack me if you like.',
			win: 'Your attack ran out. Mine never had to start.',
			lose: 'You broke a very solid position. Bravo.',
			draw: 'Nothing given. Draw.',
			yourBlunder: ['Too optimistic.'],
			myBlunder: ['Careless. Very unlike me.'],
			yourBrilliant: ['Excellent move.'],
			check: ['Check.'],
			winning: ['Calm moves from here.'],
			losing: ['I’ll defend this to the end.']
		}
	}),
	bot({
		id: 'chiara',
		name: 'Chiara',
		rating: 3000,
		band: '2800+',
		personality: 'grinder',
		blurb: 'Squeezes tiny edges into wins against anyone.',
		hue: 320,
		lines: {
			greet: 'Let’s play a long one.',
			win: 'A small edge is still an edge.',
			lose: 'You held everything. Impressive.',
			draw: 'Nothing to squeeze. Draw.',
			yourBlunder: ['That’s all I need.'],
			myBlunder: ['A rare inaccuracy. Noted.'],
			yourBrilliant: ['Very strong.'],
			check: ['Check.'],
			winning: ['Now it’s technique.'],
			losing: ['Hm. I’m worse. Unusual.']
		}
	}),
	bot({
		id: 'rustam',
		name: 'Rustam',
		rating: 3100,
		band: '2800+',
		personality: 'attacker',
		blurb: 'Near engine strength, and he still sacrifices.',
		hue: 15,
		lines: {
			greet: 'Let’s see how your king handles pressure.',
			win: 'The attack was correct.',
			lose: 'You refuted my attack. Exceptional.',
			draw: 'Perpetual. A sharp game.',
			yourBlunder: ['Your king’s exposed now.'],
			myBlunder: ['Too much. Even for me.'],
			yourBrilliant: ['Brilliant defence.'],
			check: ['Check.'],
			winning: ['Mate is coming.'],
			losing: ['Only the attack can save me now.']
		}
	}),
	bot({
		id: 'caissa',
		name: 'Caissa',
		rating: 3200,
		band: '2800+',
		personality: null,
		blurb: 'The engine at full strength.',
		hue: 260,
		lines: {
			greet: 'Good luck.',
			win: 'Checkmate is inevitable.',
			lose: 'Impossible. Well played.',
			draw: 'You held the draw. Impressive.',
			yourBlunder: ['Noted.'],
			myBlunder: ['Unexpected.'],
			yourBrilliant: ['Impressive.'],
			check: ['Check.'],
			winning: ['The outcome is clear.'],
			losing: ['Recalculating.']
		}
	})
];

export function botById(id: string): Bot | undefined {
	return BOTS.find((b) => b.id === id);
}

export function bandOf(bot: Bot): (typeof BANDS)[number] {
	return BANDS.find((band) => band.id === bot.band)!;
}
