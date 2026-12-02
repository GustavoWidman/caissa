import { describe, expect, it } from 'vitest';
import { BANDS, BOTS } from '#lib/bots/roster.ts';
import { FACES, faceOf, pieceForRating } from '#lib/bots/faces.ts';
import { faceFrom, ownFaceSpec, playerFace } from './own.ts';
import { OWN_FACES, OWN_HUES, ownProps, randomOwnFace } from './pick.ts';
import {
	FACE_PIECES,
	FACE_PROPS,
	MOODS,
	detailFor,
	faceMarkup,
	faceViewBox,
	propFits,
	type FaceSpec
} from './render.ts';

describe('faceMarkup', () => {
	it('draws every piece in every mood with paint classes and no colours', () => {
		for (const piece of FACE_PIECES)
			for (const mood of MOODS)
				for (const detail of ['full', 'simple'] as const) {
					const spec: FaceSpec = { piece, hue: 200, props: [...FACE_PROPS], accent: 30 };
					const markup = faceMarkup(spec, mood, detail);
					expect(markup).toContain('class="f-iv"');
					expect(markup).not.toMatch(/#[0-9a-f]{3,6}\b|rgb|fill="[a-z]/i);
					expect(markup).not.toContain('NaN');
				}
	});

	it('gives each mood its own drawing', () => {
		for (const piece of FACE_PIECES) {
			const spec: FaceSpec = { piece, hue: 0, props: [], accent: 0 };
			expect(new Set(MOODS.map((m) => faceMarkup(spec, m))).size).toBe(MOODS.length);
		}
	});

	it('leaves out props that do not fit the piece', () => {
		const king: FaceSpec = { piece: 'king', hue: 0, props: ['cap'], accent: 0 };
		const bare: FaceSpec = { ...king, props: [] };
		expect(propFits('cap', 'king')).toBe(false);
		expect(faceMarkup(king)).toBe(faceMarkup(bare));
		expect(faceMarkup({ ...bare, props: ['monocle'] })).not.toBe(faceMarkup(bare));
	});

	it('crops closer and drops details under 32px', () => {
		expect(detailFor(24)).toBe('simple');
		expect(detailFor(32)).toBe('full');
		expect(faceViewBox('pawn', 'simple')).not.toBe(faceViewBox('pawn', 'full'));
		const spec: FaceSpec = { piece: 'knight', hue: 0, props: ['monocle'], accent: 0 };
		expect(faceMarkup(spec, 'neutral', 'simple').length).toBeLessThan(faceMarkup(spec).length);
	});
});

describe('bot faces', () => {
	it('draws each bot as the piece of its rating, Caissa as a queen with a laurel', () => {
		for (const bot of BOTS) {
			const face = faceOf(bot);
			if (bot.id === 'caissa') {
				expect(face.piece).toBe('queen');
				expect(face.props).toContain('laurel');
			} else expect(face.piece).toBe(pieceForRating(bot.rating));
		}
		expect(pieceForRating(250)).toBe('pawn');
		expect(pieceForRating(900)).toBe('pawn');
		expect(pieceForRating(1000)).toBe('knight');
		expect(pieceForRating(1400)).toBe('bishop');
		expect(pieceForRating(1800)).toBe('rook');
		expect(pieceForRating(2300)).toBe('rook');
		expect(pieceForRating(2400)).toBe('queen');
		expect(pieceForRating(2800)).toBe('king');
	});

	it('gives every bot of the roster a face of its own, with props that fit', () => {
		for (const bot of BOTS) expect(FACES[bot.id]).toBeDefined();
		for (const face of Object.values(FACES))
			for (const prop of face.props) expect(propFits(prop, face.piece)).toBe(true);
	});

	it('tells the bots of one band apart by face', () => {
		for (const band of BANDS) {
			const faces = BOTS.filter((b) => b.band === band.id).map((b) => faceOf(b));
			const keys = faces.map((f) => `${f.piece} ${f.hue} ${[...f.props].sort().join(',')}`);
			expect(new Set(keys).size, band.id).toBe(faces.length);
			const props = faces.map((f) => [...f.props].sort().join(','));
			expect(new Set(props).size, band.id).toBe(faces.length);
		}
	});

	it('builds the same face for an unknown bot every time, without the laurel', () => {
		const seen = new Set<string>();
		for (let i = 0; i < 49; i++) {
			const bot = { id: `bot-${i}`, rating: 250 + 60 * i, hue: (i * 47) % 360 };
			const face = faceOf(bot as Parameters<typeof faceOf>[0]);
			expect(faceOf(bot as Parameters<typeof faceOf>[0])).toEqual(face);
			expect(face.piece).toBe(pieceForRating(bot.rating));
			expect(face.props.length).toBeGreaterThan(0);
			expect(face.props).not.toContain('laurel');
			for (const prop of face.props) expect(propFits(prop, face.piece)).toBe(true);
			seen.add(JSON.stringify(face));
		}
		expect(seen.size).toBe(49);
	});
});

describe('player faces', () => {
	const own = { piece: 'pawn', hue: 10, prop: null } as const;
	const picked = { piece: 'rook', hue: 200, prop: 'scarf' } as const;

	it('draws a friend on another device with the face they picked', () => {
		expect(playerFace({ kind: 'friend', name: 'Bo', face: picked }, own)).toEqual(
			ownFaceSpec(picked)
		);
	});

	it('draws a friend without a face as an initial, never as the player', () => {
		expect(playerFace({ kind: 'friend', name: 'Bo' }, own)).toBeNull();
		expect(playerFace({ kind: 'human', name: 'Friend' }, own)).toBeNull();
		expect(playerFace({ kind: 'human', name: 'Ana' }, own)).toEqual(ownFaceSpec(own));
	});
});

describe('faceFrom', () => {
	it('reads a face another app sent, and nothing else', () => {
		expect(faceFrom({ piece: 'rook', hue: 380, prop: 'scarf' })).toEqual({
			piece: 'rook',
			hue: 20,
			prop: 'scarf'
		});
		expect(faceFrom({ piece: 'knight', hue: 5, prop: null })).toEqual({
			piece: 'knight',
			hue: 5,
			prop: null
		});
		for (const bad of [null, 'rook', {}, { piece: 'dragon', hue: 1, prop: null }])
			expect(faceFrom(bad)).toBeNull();
		expect(faceFrom({ piece: 'rook', hue: '1', prop: null })).toBeNull();
		expect(faceFrom({ piece: 'rook', hue: 1, prop: 'cape' })).toBeNull();
	});
});

describe('the faces a player can pick', () => {
	it('are every piece, bare or with one prop that fits it, on every hue', () => {
		const keys = new Set(OWN_FACES.map((f) => `${f.piece} ${f.hue} ${f.prop}`));
		expect(keys.size).toBe(OWN_FACES.length);
		let count = 0;
		for (const piece of FACE_PIECES)
			for (const prop of [null, ...FACE_PROPS])
				for (const hue of OWN_HUES) {
					const fits = prop === null || (prop !== 'laurel' && propFits(prop, piece));
					expect(keys.has(`${piece} ${hue} ${prop}`)).toBe(fits);
					if (fits) count++;
				}
		expect(OWN_FACES).toHaveLength(count);
		expect(OWN_FACES).toHaveLength(948);
		expect(ownProps('queen')).not.toContain('laurel');
	});

	it('are each as likely to be drawn as any other', () => {
		const n = OWN_FACES.length;
		expect(randomOwnFace(() => 0)).toEqual(OWN_FACES[0]);
		expect(randomOwnFace(() => (n - 1) / n)).toEqual(OWN_FACES[n - 1]);
		for (let i = 0; i < n; i++) expect(randomOwnFace(() => (i + 0.5) / n)).toBe(OWN_FACES[i]);
	});

	it('show their prop at both levels of detail', () => {
		for (const face of OWN_FACES)
			for (const detail of ['full', 'simple'] as const) {
				const markup = faceMarkup(ownFaceSpec(face), 'neutral', detail);
				expect(markup).not.toContain('NaN');
				if (face.prop)
					expect(markup, `${face.piece} ${face.prop} ${detail}`).not.toBe(
						faceMarkup(ownFaceSpec({ ...face, prop: null }), 'neutral', detail)
					);
			}
	});
});
