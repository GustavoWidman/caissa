<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { session } from '#lib/sync/session.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Section from '#lib/ui/Section.svelte';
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

{#snippet inviteField()}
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
{/snippet}

{#if view.kind !== 'hidden'}
	<Section title="Account">
		<List>
			{#if view.kind === 'signed-out'}
				<form onsubmit={turnOn}>
					<ListRow
						title="Sync"
						subtitle="Keep your games, puzzles and settings on all your devices."
						stacked={view.invite}
					>
						{#snippet trailing()}
							<span class="controls">
								{#if view.invite}{@render inviteField()}{/if}
								<Button
									size="sm"
									variant="primary"
									type="submit"
									disabled={busy || (view.invite && !invite.trim())}
								>
									Turn on
								</Button>
							</span>
						{/snippet}
					</ListRow>
				</form>
				<ListRow
					title="Link this device"
					subtitle="To an account you already use on another device."
					href={resolve('/account/link')}
				/>
			{:else}
				<ListRow title="Sync">
					{#snippet subtitle()}<span role="status">{view.status}</span>{/snippet}
					{#snippet trailing()}
						<Button size="sm" onclick={() => session.syncNow()} disabled={session.syncing}>
							Sync now
						</Button>
					{/snippet}
				</ListRow>
				{#if view.notice === 'restore'}
					<form onsubmit={restore}>
						<ListRow
							title="Restore the account"
							subtitle="Create it again from the games, puzzles and settings on this device, or sign out."
							tone="warning"
							stacked={view.invite}
						>
							{#snippet trailing()}
								<span class="controls">
									{#if view.invite}{@render inviteField()}{/if}
									<Button
										size="sm"
										variant="primary"
										type="submit"
										disabled={busy || (view.invite && !invite.trim())}
									>
										Restore
									</Button>
								</span>
							{/snippet}
						</ListRow>
					</form>
				{:else if view.notice === 'full'}
					<ListRow title="Delete games you no longer need to make room." tone="warning" />
				{/if}
				{#if view.conflicts}
					<ListRow
						title={view.conflicts}
						subtitle="Choose which version to keep."
						tone="warning"
						href={resolve('/account/conflicts')}
					/>
				{/if}
				{#if view.storage}
					{@const storage = view.storage}
					<ListRow title="Storage">
						{#snippet subtitle()}<span class="tabular">{storage.text}</span>{/snippet}
						{#snippet trailing()}
							<span
								class="meter"
								role="meter"
								aria-label="Storage used"
								aria-valuemin="0"
								aria-valuemax="1"
								aria-valuenow={storage.used}
							>
								<span style:width="{Math.max(storage.used * 100, 1)}%"></span>
							</span>
						{/snippet}
					</ListRow>
				{/if}
				{#if view.setAside}
					<ListRow title="Waiting for an update" subtitle={view.setAside} />
				{/if}
				<ListRow title="Link a device" href={resolve('/account/code')} />
				{#if passkeys}
					<ListRow title="Passkey" subtitle="Sign in on a new device without this one.">
						{#snippet trailing()}
							<Button size="sm" onclick={addPasskey} disabled={busy}>Add</Button>
						{/snippet}
					</ListRow>
				{/if}
				<ListRow title="Sign out" onclick={askSignOut} disabled={busy} />
				<ListRow
					title="Delete account"
					tone="danger"
					onclick={() => (confirmDelete = true)}
					disabled={busy}
				/>
			{/if}
		</List>
		{#if error}<p class="note warn" role="alert">{error}</p>{/if}
		{#if note}<p class="note" role="status">{note}</p>{/if}
	</Section>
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
	.controls {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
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
