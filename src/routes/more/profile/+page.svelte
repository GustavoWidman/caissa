<script lang="ts">
	import Face from '#lib/faces/Face.svelte';
	import { ownFaceSpec } from '#lib/faces/own.ts';
	import { OWN_HUES, ownProps } from '#lib/faces/pick.ts';
	import { FACE_PIECES, propFits, type FacePiece, type FaceProp } from '#lib/faces/render.ts';
	import { playerRating } from '#lib/store/rating.ts';
	import { settings } from '#lib/store/settings.svelte.ts';
	import Choices from '#lib/ui/Choices.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { library } from '../../library.svelte.ts';
	import Screen from '../Screen.svelte';

	const s = $derived(settings.current);
	const face = $derived(s.face);
	const rating = $derived(library.games ? playerRating(library.games) : null);

	const PROP_NAMES: Readonly<Record<FaceProp, string>> = {
		roundGlasses: 'Round glasses',
		squareGlasses: 'Square glasses',
		monocle: 'Monocle',
		mustache: 'Mustache',
		beard: 'Beard',
		freckles: 'Freckles',
		beret: 'Beret',
		cap: 'Cap',
		headband: 'Headband',
		scarf: 'Scarf',
		bowTie: 'Bow tie',
		headphones: 'Headphones',
		earring: 'Earring',
		flower: 'Flower',
		laurel: 'Laurel'
	};
	const NONE = 'none';
	const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

	const PIECES = FACE_PIECES.map((piece) => ({ value: piece, label: capital(piece) }));
	const HUES = OWN_HUES.map((hue) => ({ value: String(hue), label: `Hue ${hue}` }));
	const props = $derived([
		{ value: NONE, label: 'None' },
		...ownProps(face.piece).map((prop) => ({ value: prop, label: PROP_NAMES[prop] }))
	]);

	function pickPiece(piece: FacePiece) {
		const prop = face.prop && propFits(face.prop, piece) ? face.prop : null;
		settings.update({ face: { ...face, piece, prop } });
	}
</script>

{#snippet pieceTile(choice: { value: FacePiece; label: string })}
	<span class="tile">
		<Face spec={ownFaceSpec({ ...face, piece: choice.value })} size={36} />
		{choice.label}
	</span>
{/snippet}

{#snippet hueTile(choice: { value: string })}
	<span class="hue" style:--hue={choice.value}></span>
{/snippet}

{#snippet propTile(choice: { value: string; label: string })}
	<span class="tile">
		<Face
			spec={ownFaceSpec({
				...face,
				prop: choice.value === NONE ? null : (choice.value as FaceProp)
			})}
			size={36}
		/>
		<span class="name">{choice.label}</span>
	</span>
{/snippet}

<Screen title="Profile">
	<div class="you">
		<Face spec={ownFaceSpec(face)} size={96} />
		<p class="rating">
			<span class="you-name">{s.playerName}</span>
			{#if rating && rating.games > 0}
				<span class="figure tabular">{Math.round(rating.rating)}</span>
				<span class="games tabular">
					{rating.games}
					{rating.games === 1 ? 'rated game' : 'rated games'}
				</span>
			{:else}
				<span class="games">Unrated</span>
			{/if}
		</p>
	</div>

	<List>
		<ListRow title="Your name" label>
			{#snippet trailing()}
				<TextField
					type="text"
					maxlength={24}
					autocomplete="nickname"
					value={s.playerName}
					onchange={(e) => settings.update({ playerName: e.currentTarget.value.trim() || 'You' })}
					--field-width="16rem"
				/>
			{/snippet}
		</ListRow>
	</List>

	<List>
		<ListRow title="Piece" stacked>
			{#snippet trailing()}
				<div class="tiles pieces">
					<Choices
						options={PIECES}
						value={face.piece}
						label="Piece"
						onchange={pickPiece}
						option={pieceTile}
					/>
				</div>
			{/snippet}
		</ListRow>
		<ListRow title="Colour" stacked>
			{#snippet trailing()}
				<div class="tiles hues">
					<Choices
						options={HUES}
						value={String(face.hue)}
						label="Colour"
						onchange={(hue) => settings.update({ face: { ...face, hue: Number(hue) } })}
						option={hueTile}
					/>
				</div>
			{/snippet}
		</ListRow>
		<ListRow title="Extra" stacked>
			{#snippet trailing()}
				<div class="tiles props">
					<Choices
						options={props}
						value={face.prop ?? NONE}
						label="Extra"
						onchange={(prop) =>
							settings.update({
								face: { ...face, prop: prop === NONE ? null : (prop as FaceProp) }
							})}
						option={propTile}
					/>
				</div>
			{/snippet}
		</ListRow>
	</List>
</Screen>

<style>
	.you {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		padding-inline: var(--space-4);
	}

	.rating {
		display: flex;
		flex-direction: column;
		gap: var(--space-half);
		min-width: 0;
		font-family: var(--font-display);
		font-weight: var(--weight-heavy);
		line-height: var(--leading-tight);
	}

	.you-name {
		overflow: hidden;
		color: var(--text-strong);
		font-size: var(--text-2xl);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.figure {
		color: var(--primary-text);
		font-size: var(--text-xl);
	}

	.games {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-regular);
	}

	.tiles {
		--columns: 3;
		--choice-padding: var(--space-2) var(--space-1);
		padding-bottom: var(--space-2);
	}

	.tile {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
		max-width: 100%;
		font-size: var(--text-sm);
	}

	/* A long name, as Round glasses, takes a second line rather than losing its end. */
	.name {
		max-width: 100%;
		line-height: var(--leading-snug);
		text-align: center;
	}

	.hues {
		--columns: 6;
		--choice-padding: var(--space-1);
	}

	.hue {
		width: 100%;
		height: 1.75rem;
		border-radius: var(--radius-sm);
		background: light-dark(oklch(0.56 0.075 var(--hue)), oklch(0.52 0.075 var(--hue)));
	}

	@media (min-width: 560px) {
		.pieces,
		.props {
			--columns: 6;
		}

		.hues {
			--columns: 12;
		}
	}
</style>
