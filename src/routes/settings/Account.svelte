<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { session } from '#lib/sync/session.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import { accountView, errorText } from './account.ts';

	let now = $state(Date.now());
	onMount(() => {
		void session.checkMode();
		void session.refresh();
		const tick = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(tick);
	});

	const view = $derived(
		accountView({
			mode: session.mode,
			account: session.account,
			syncing: session.syncing,
			problem: session.problem,
			now
		})
	);

	const passkeys = typeof PublicKeyCredential !== 'undefined';

	let invite = $state('');
	let busy = $state(false);
	let error = $state('');
	let note = $state('');
	let confirmSignOut = $state(false);
	let confirmDelete = $state(false);

	async function act(task: () => Promise<unknown>) {
		busy = true;
		error = '';
		note = '';
		try {
			await task();
		} catch (failure) {
			error = errorText(failure);
		} finally {
			busy = false;
		}
	}

	const code = () => invite.trim() || undefined;

	function turnOn(event: SubmitEvent) {
		event.preventDefault();
		void act(async () => {
			await session.turnOn(code());
			invite = '';
		});
	}

	function restore(event: SubmitEvent) {
		event.preventDefault();
		void act(async () => {
			await session.restore(code());
			invite = '';
		});
	}

	function addPasskey() {
		void act(async () => {
			const added = await session.addPasskey();
			if (added === 'added') note = 'Passkey added.';
			if (added === 'unsupported')
				error = 'Passkeys do not work with this browser or password manager.';
		});
	}

	async function askSignOut() {
		await session.refresh();
		confirmSignOut = true;
	}
</script>

{#if view.kind !== 'hidden'}
	<section aria-labelledby="account">
		<h2 id="account">Account</h2>
		<div class="group">
			{#if view.kind === 'signed-out'}
				<form class="row" class:stacked={view.invite} onsubmit={turnOn}>
					<span class="text">
						<span>Sync</span>
						<span class="description">
							Keep your games, puzzles and settings on all your devices.
						</span>
					</span>
					<span class="controls">
						{#if view.invite}
							<input
								class="text-input"
								type="text"
								placeholder="Invite code"
								aria-label="Invite code"
								autocomplete="off"
								autocapitalize="off"
								spellcheck="false"
								bind:value={invite}
							/>
						{/if}
						<Button
							size="sm"
							variant="primary"
							type="submit"
							disabled={busy || (view.invite && !invite.trim())}
						>
							Turn on
						</Button>
					</span>
				</form>
				<a class="row nav" href={resolve('/account/link')}>
					<span class="text">
						<span>Link this device</span>
						<span class="description">To an account you already use on another device.</span>
					</span>
					<Icon name="chevron" />
				</a>
			{:else}
				<div class="row">
					<span class="text">
						<span>Sync</span>
						<span class="description" role="status">{view.status}</span>
					</span>
					<Button size="sm" onclick={() => session.syncNow()} disabled={session.syncing}>
						Sync now
					</Button>
				</div>
				{#if view.notice === 'restore'}
					<form class="row notice" class:stacked={view.invite} onsubmit={restore}>
						<span class="text">
							<span>Restore the account</span>
							<span class="description">
								Create it again from the games, puzzles and settings on this device, or sign out.
							</span>
						</span>
						<span class="controls">
							{#if view.invite}
								<input
									class="text-input"
									type="text"
									placeholder="Invite code"
									aria-label="Invite code"
									autocomplete="off"
									autocapitalize="off"
									spellcheck="false"
									bind:value={invite}
								/>
							{/if}
							<Button
								size="sm"
								variant="primary"
								type="submit"
								disabled={busy || (view.invite && !invite.trim())}
							>
								Restore
							</Button>
						</span>
					</form>
				{:else if view.notice === 'full'}
					<p class="row notice description">Delete games you no longer need to make room.</p>
				{/if}
				{#if view.conflicts}
					<a class="row nav notice" href={resolve('/account/conflicts')}>
						<span class="text">
							<span>{view.conflicts}</span>
							<span class="description">Choose which version to keep.</span>
						</span>
						<Icon name="chevron" />
					</a>
				{/if}
				{#if view.storage}
					<div class="row">
						<span class="text">
							<span>Storage</span>
							<span class="description tabular">{view.storage.text}</span>
						</span>
						<span
							class="meter"
							role="meter"
							aria-label="Storage used"
							aria-valuemin="0"
							aria-valuemax="1"
							aria-valuenow={view.storage.used}
						>
							<span style:width="{Math.max(view.storage.used * 100, 1)}%"></span>
						</span>
					</div>
				{/if}
				{#if view.setAside}
					<div class="row">
						<span class="text">
							<span>Waiting for an update</span>
							<span class="description">{view.setAside}</span>
						</span>
					</div>
				{/if}
				<a class="row nav" href={resolve('/account/code')}>
					<span>Link a device</span>
					<Icon name="chevron" />
				</a>
				{#if passkeys}
					<div class="row">
						<span class="text">
							<span>Passkey</span>
							<span class="description">Sign in on a new device without this one.</span>
						</span>
						<Button size="sm" onclick={addPasskey} disabled={busy}>Add</Button>
					</div>
				{/if}
				<button type="button" class="row action" onclick={askSignOut} disabled={busy}>
					Sign out
				</button>
				<button
					type="button"
					class="row action danger"
					onclick={() => (confirmDelete = true)}
					disabled={busy}
				>
					Delete account
				</button>
			{/if}
		</div>
		{#if error}<p class="note warn" role="alert">{error}</p>{/if}
		{#if note}<p class="note" role="status">{note}</p>{/if}
	</section>
{/if}

<Dialog
	bind:open={confirmSignOut}
	title="Sign out?"
	confirmLabel="Sign out"
	onconfirm={() => act(() => session.signOut())}
>
	This device stops syncing and keeps its games, puzzles and settings.
	{#if view.kind === 'linked' && view.unsynced}{view.unsynced}{/if}
</Dialog>

<Dialog
	bind:open={confirmDelete}
	title="Delete the account?"
	confirmLabel="Delete"
	danger
	onconfirm={() => act(() => session.deleteAccount())}
>
	The server deletes everything it synced, and your other devices stop syncing. Each device keeps
	its own games.
</Dialog>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		min-width: 0;
	}

	h2 {
		padding-left: var(--space-4);
		font-size: var(--text-sm);
		color: var(--text-muted);
	}

	.group {
		display: flex;
		flex-direction: column;
		padding: 0 var(--space-4);
		border-radius: var(--radius-lg);
		background: var(--surface);
		min-width: 0;
	}

	.group > :global(* + *) {
		border-top: 1px solid var(--border);
	}

	.row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-2) var(--space-3);
		min-height: 3rem;
		padding: var(--space-2) 0;
	}

	.row > span {
		white-space: nowrap;
	}

	.stacked {
		flex-direction: column;
		align-items: stretch;
	}

	.text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.row > .text {
		flex: 1 1 0;
		white-space: normal;
	}

	.stacked > .text {
		flex: none;
	}

	.description {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.notice .text > :first-child,
	p.notice {
		color: var(--warning);
	}

	.nav {
		color: inherit;
		text-decoration: none;
	}

	/* Never first in its group, so always under a rule. */
	.action {
		width: 100%;
		border: 0;
		border-top: 1px solid var(--border);
		border-radius: 0;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
	}

	.action:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.danger {
		color: var(--danger);
	}

	.nav :global(.icon) {
		color: var(--text-faint);
	}

	.controls {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.stacked .controls {
		justify-content: flex-end;
	}

	.text-input {
		flex: 1 1 8rem;
		max-width: 16rem;
		min-width: 0;
		height: 2rem;
		padding: 0 var(--space-3);
		border: 0;
		border-radius: var(--radius-sm);
		background: var(--surface-3);
		font-size: var(--text-md);
	}

	/* iOS zooms into a focused field set under 16px. */
	@media (max-width: 759px) {
		.text-input {
			font-size: var(--text-lg);
		}
	}

	.text-input:focus {
		outline: 2px solid var(--focus);
		outline-offset: 0;
	}

	.meter {
		flex: 0 1 8rem;
		height: 6px;
		border-radius: var(--radius-full);
		background: var(--track);
		overflow: hidden;
	}

	.meter > span {
		display: block;
		height: 100%;
		background: var(--primary);
	}

	.note {
		padding-left: var(--space-4);
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.warn {
		color: var(--warning);
	}
</style>
