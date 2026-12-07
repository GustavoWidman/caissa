<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import type { ListedPasskey } from '#lib/sync/client.ts';
	import { session } from '#lib/sync/session.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import List from '#lib/ui/List.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import IconTile from '#lib/ui/IconTile.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import Screen from '../more/Screen.svelte';
	import { accountView, addedText, errorText, passkeyText } from './account.ts';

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
	/** The account's passkeys, once the server has listed them. */
	let listed = $state.raw<readonly ListedPasskey[]>([]);
	/** Open while the player decides whether the server may keep the key for a new passkey. */
	let askHeld = $state(false);
	let answerHeld: (agrees: boolean) => void = () => undefined;
	let deleting = $state.raw<ListedPasskey | null>(null);
	let confirmDeletePasskey = $state(false);

	const linked = $derived(session.account.kind === 'linked');
	$effect(() => {
		if (linked && passkeys) untrack(() => void list());
	});

	async function list() {
		try {
			listed = await session.passkeys();
		} catch {
			// Offline, or the server no longer knows the account: the rows above say which.
		}
	}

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
			const said = addedText(
				await session.addPasskey(
					() =>
						new Promise<boolean>((resolve) => {
							answerHeld = resolve;
							askHeld = true;
						})
				)
			);
			if (said && 'note' in said) note = said.note;
			if (said && 'error' in said) error = said.error;
			await list();
		});
	}

	function deletePasskey(passkey: ListedPasskey) {
		void act(async () => {
			await session.deletePasskey(passkey.hash);
			note = 'Passkey deleted. Remove it from your password manager as well.';
			await list();
		});
	}

	async function askSignOut() {
		await session.refresh();
		confirmSignOut = true;
	}
</script>

{#snippet inviteField()}
	<TextField
		type="text"
		placeholder="Invite code"
		aria-label="Invite code"
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		bind:value={invite}
	/>
{/snippet}

<Screen title="Account">
	{#if view.kind === 'hidden'}
		{#if session.mode === 'off' && session.account.kind === 'signed-out'}
			<EmptyState
				icon="sync"
				text="This server does not sync, so this device keeps its games to itself."
			/>
		{/if}
	{:else}
		<List>
			{#if view.kind === 'signed-out'}
				<form onsubmit={turnOn}>
					<ListRow
						title="Sync"
						subtitle="Keep your games, puzzles and settings on all your devices."
						stacked={view.invite}
					>
						{#snippet media()}<IconTile icon="sync" tint="blue" />{/snippet}
						{#snippet trailing()}
							<span class="controls">
								{#if view.invite}{@render inviteField()}{/if}
								<Button
									size={view.invite ? 'md' : 'sm'}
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
				>
					{#snippet media()}<IconTile icon="link" tint="teal" />{/snippet}
				</ListRow>
			{:else}
				<ListRow title="Sync">
					{#snippet media()}<IconTile icon="sync" tint="blue" />{/snippet}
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
										size={view.invite ? 'md' : 'sm'}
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
				<ListRow title="Link another device" href={resolve('/account/code')} />
				{#if passkeys}
					<ListRow title="Passkey" subtitle="Sign in on a new device without this one.">
						{#snippet trailing()}
							<Button size="sm" onclick={addPasskey} disabled={busy}>Add</Button>
						{/snippet}
					</ListRow>
					{#each listed as passkey (passkey.hash)}
						{@const text = passkeyText(passkey)}
						<ListRow title={text.title} subtitle={text.subtitle}>
							{#snippet trailing()}
								<Button
									size="sm"
									onclick={() => {
										deleting = passkey;
										confirmDeletePasskey = true;
									}}
									disabled={busy}
								>
									Delete
								</Button>
							{/snippet}
						</ListRow>
					{/each}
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
	{/if}
</Screen>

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
	bind:open={askHeld}
	title="Let the server keep your key?"
	confirmLabel="Let the server keep it"
	deliberate
	onconfirm={() => answerHeld(true)}
	oncancel={() => answerHeld(false)}
>
	Your password manager cannot keep your sync key end to end. caissa's server can keep it for this
	passkey instead, and the server could then read your synced games, puzzles and settings. Scanning
	the code under Link another device links a new device without that.
</Dialog>

<Dialog
	bind:open={confirmDeletePasskey}
	title="Delete this passkey?"
	confirmLabel="Delete"
	danger
	onconfirm={() => deleting && deletePasskey(deleting)}
>
	It no longer links a new device, and the server forgets what it keeps for it.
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
	/* Under the text, the field takes the row's width and the button ends it. */
	.controls {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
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
