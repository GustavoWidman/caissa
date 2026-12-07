<script lang="ts">
	import type { FaceSpec } from '#lib/faces/render.ts';
	import {
		draftOf,
		isOpening,
		isReady,
		phaseOf,
		type OnlineMatch,
		type Role,
		type Terms
	} from '#lib/online/index.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Chip from '#lib/ui/Chip.svelte';
	import ConnectionChip from '#lib/ui/ConnectionChip.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { colorOf, friendName, lobbyView, termRows } from '../lobby.ts';
	import TermsSheet from './TermsSheet.svelte';

	interface Props {
		match: OnlineMatch;
		/** The link to send, with its key; only the host shows it. */
		link: string | null;
		you: { readonly name: string; readonly face: FaceSpec; readonly rating: number | null };
		friendFace: FaceSpec | null;
		/** Called with the host's terms whenever it changes them before the friend joins. */
		onopening: (terms: Terms) => void;
	}

	let { match, link, you, friendFace, onopening }: Props = $props();

	const lobby = $derived(match.lobby);
	const me: Role = $derived(lobby.role);
	const them: Role = $derived(me === 'host' ? 'guest' : 'host');
	const phase = $derived(phaseOf(lobby));
	const view = $derived(lobbyView(lobby));
	const friend = $derived(lobby.peer ? friendName(lobby.peer.name) : 'Your friend');
	const opening = $derived(isOpening(lobby));
	/** The friend joined once, so their absence now means they left. */
	const left = $derived(!!lobby.peer && !match.peerPresent);
	const rows = $derived(
		view.shown ? termRows(view.shown, lobby.agreed?.terms ?? null, me, friend) : []
	);
	const readyMe = $derived(isReady(lobby, me));
	const readyThem = $derived(isReady(lobby, them));
	const starting = $derived(phase === 'starting' || phase === 'locked');

	let editing = $state(false);
	let copied = $state(false);
	const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

	function change(terms: Terms) {
		if (opening) {
			match.act({ type: 'setOpening', terms });
			onopening(terms);
		} else match.act({ type: 'propose', terms });
	}

	function sideOf(role: Role): string {
		const terms = lobby.agreed?.terms;
		if (!terms) return '';
		const color = colorOf(terms, role);
		// A random side shows in the terms; a seat names only a settled side.
		return color === 'random' ? '' : color === 'white' ? 'White' : 'Black';
	}

	async function copy() {
		if (!link) return;
		try {
			await navigator.clipboard.writeText(link);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			copied = false;
		}
	}

	function share() {
		if (link) void navigator.share({ title: 'Play chess with me', url: link }).catch(() => {});
	}

	/** The link as it reads in the box, without the key. */
	const shownLink = $derived(link?.replace(/^https?:\/\//, '').replace(/#.*$/, '') ?? '');

	const FAILURE = $derived(
		lobby.failure?.kind === 'version'
			? `${friend} has another version of caissa. Both of you reload the page and open the link again.`
			: 'This link stopped working. Make a new one to play.'
	);
</script>

{#snippet seat(role: Role)}
	{@const mine = role === me}
	{@const rating = mine ? you.rating : (lobby.peer?.rating ?? null)}
	{@const side = sideOf(role)}
	<div class="seat" data-seat={mine ? 'you' : 'friend'}>
		{#if mine}
			<Avatar name={you.name} face={you.face} size={72} />
			<b>You</b>
		{:else if lobby.peer}
			<Avatar name={friend} face={friendFace} size={72} />
			<b>{friend}</b>
		{:else}
			<span class="empty" aria-hidden="true"><Icon name="link" size={28} /></span>
			<b class="muted">Waiting</b>
		{/if}
		<span class="meta tabular">
			{[side, rating === null ? '' : String(rating)].filter(Boolean).join(' · ')}
		</span>
		{#if lobby.peer}
			{@const ready = mine ? readyMe : readyThem}
			<span class="ready">
				<Chip tone={ready ? 'positive' : 'neutral'}>{ready ? 'Ready' : 'Not ready'}</Chip>
			</span>
		{/if}
	</div>
{/snippet}

<section class="lobby card" aria-label="Lobby">
	<div class="connection"><ConnectionChip state={match.connection} /></div>

	<div class="seats">
		{@render seat(me)}
		<span class="vs" aria-hidden="true">vs</span>
		{@render seat(them)}
	</div>

	{#if lobby.failure}
		<p class="notice danger" role="alert">{FAILURE}</p>
	{:else if !lobby.agreed}
		<p class="notice">Waiting for the host.</p>
	{:else if !lobby.peer}
		<p class="notice">Send your friend the link below.</p>
	{:else if left}
		<p class="notice" role="status">{friend} left. They can come back with the same link.</p>
	{/if}

	{#if link && (!lobby.peer || left)}
		<div class="invite">
			<span class="link">{shownLink}</span>
			<Button size="sm" icon={copied ? 'check' : 'copy'} onclick={copy}>
				<!-- Both labels hold the button's width, so it keeps its size as one replaces the other. -->
				<span class="labels">
					<span class:shown={!copied}>Copy</span>
					<span class:shown={copied}>Copied</span>
				</span>
			</Button>
			{#if canShare}
				<Button size="sm" icon="share" onclick={share}>Share</Button>
			{/if}
		</div>
	{/if}

	{#if rows.length}
		<div class="terms" role="group" aria-labelledby="terms-title">
			<div class="terms-head">
				<h2 id="terms-title">Terms</h2>
				{#if view.settled}<Chip tone="positive" icon="check">Both agree</Chip>{/if}
			</div>
			{#each rows as row (row.key)}
				<div class="term" class:changed={row.changed}>
					<span class="t-label">{row.label}</span>
					<span class="t-value">{row.value}</span>
					{#if row.changed}
						<span class="t-chip">
							<Chip tone="warning">
								{view.pending === 'friend' ? `${friend} changed this` : `Waiting for ${friend}`}
							</Chip>
						</span>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#if !lobby.failure && view.shown}
		{#if starting}
			<p class="notice" role="status">Starting the game</p>
		{:else if view.pending === 'friend'}
			<div class="row">
				<Button variant="primary" onclick={() => match.act({ type: 'accept' })}>
					Agree to the change
				</Button>
				<Button onclick={() => match.act({ type: 'decline' })}>Change it back</Button>
			</div>
			{#if view.alsoMine}
				<p class="notice small">Your own change is waiting for {friend} too.</p>
			{/if}
		{:else if view.pending === 'me'}
			<div class="row">
				<Button onclick={() => match.act({ type: 'withdraw' })}>Take back your change</Button>
			</div>
		{:else}
			<div class="row">
				<Button icon="pencil" onclick={() => (editing = true)}>Change terms</Button>
				{#if lobby.peer}
					<Button
						variant={readyMe ? 'secondary' : 'primary'}
						disabled={!view.settled}
						onclick={() => match.act({ type: readyMe ? 'unready' : 'ready' })}
					>
						{readyMe ? 'Not ready' : 'Ready'}
					</Button>
				{/if}
			</div>
		{/if}
		<p class="lock">
			<Icon name="lock" size={14} />
			When you are both ready, these terms lock for the whole game.
		</p>
	{/if}
</section>

{#if view.shown}
	<TermsSheet
		bind:open={editing}
		terms={draftOf(lobby) ?? view.shown}
		role={me}
		{friend}
		onchange={change}
	/>
{/if}

<style>
	.lobby {
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
		padding: var(--space-4);
	}

	.connection {
		display: flex;
		justify-content: center;
	}

	.seats {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
	}

	.seat {
		display: grid;
		justify-items: center;
		gap: var(--space-half);
		min-width: 0;
		text-align: center;
	}

	.seat > :global(:first-child) {
		margin-bottom: var(--space-2);
	}

	.seat b {
		max-width: 100%;
		overflow: hidden;
		color: var(--text-strong);
		font-family: var(--font-display);
		font-size: var(--text-lg);
		font-weight: var(--weight-heavy);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.empty {
		display: grid;
		place-items: center;
		width: 72px;
		height: 72px;
		border: 2px dashed var(--border-strong);
		border-radius: var(--radius-md);
		color: var(--text-faint);
	}

	.seat b.muted,
	.meta {
		color: var(--text-muted);
	}

	.meta {
		font-size: var(--text-sm);
		min-height: 1.25em;
	}

	/* Between the seats, a small round badge. */
	.vs {
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		margin-bottom: var(--space-6);
		border-radius: 50%;
		background: var(--surface-3);
		color: var(--text-muted);
		font-family: var(--font-display);
		font-size: var(--text-sm);
		font-weight: var(--weight-heavy);
	}

	.ready {
		margin-top: var(--space-1);
	}

	.notice {
		color: var(--text-muted);
		text-align: center;
	}

	/* The sentence that sends the link sits right over it. */
	.notice:has(+ .invite) {
		margin-bottom: calc(-1 * var(--space-2));
	}

	.notice.small {
		font-size: var(--text-sm);
	}

	.notice.danger {
		color: var(--danger);
	}

	.terms {
		display: grid;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		overflow: hidden;
	}

	.terms-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		min-height: 2.5rem;
		padding: var(--space-1) var(--space-3);
		border-bottom: 1px solid var(--border);
	}

	h2 {
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: var(--weight-medium);
	}

	.term {
		display: grid;
		grid-template-columns: 7rem 1fr;
		gap: var(--space-1) var(--space-3);
		align-items: baseline;
		padding: var(--space-2) var(--space-3);
		font-size: var(--text-sm);
	}

	.term + .term {
		border-top: 1px solid var(--border);
	}

	.term.changed {
		background: var(--warning-soft);
	}

	.t-label {
		color: var(--text-muted);
	}

	.t-value {
		font-weight: var(--weight-medium);
	}

	.t-chip {
		grid-column: 2;
		display: flex;
	}

	.row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: var(--space-2);
	}

	/* The lock leads the sentence's first line, wherever the sentence wraps. */
	.lock {
		color: var(--text-muted);
		font-size: var(--text-sm);
		text-align: center;
		text-wrap: balance;
	}

	.lock :global(.icon) {
		display: inline-block;
		margin-right: var(--space-1);
		vertical-align: -2px;
	}

	.invite {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
		border-radius: var(--radius-md);
		background: var(--surface-2);
	}

	.link {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--text-sm);
		-webkit-user-select: text;
		user-select: text;
	}

	.labels {
		display: grid;
	}

	.labels > span {
		grid-area: 1 / 1;
		visibility: hidden;
	}

	.labels > .shown {
		visibility: visible;
	}

	@media (min-width: 760px) {
		.lobby {
			padding: var(--space-5);
		}
	}
</style>
