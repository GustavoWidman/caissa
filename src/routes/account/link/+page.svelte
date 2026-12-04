<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { keyIn } from '#lib/sync/keys.ts';
	import { session } from '#lib/sync/session.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import { errorText } from '../../settings/account.ts';
	import { getStore } from '../../store.ts';
	import Scanner from '../Scanner.svelte';
	import Screen from '../Screen.svelte';

	type Phase =
		| { readonly kind: 'choose' }
		| { readonly kind: 'scanning' }
		/** Opened from a link, which links only once the player says so. */
		| { readonly kind: 'confirm'; readonly key: string }
		/** The key is another account's than the one this device syncs with. */
		| { readonly kind: 'switch'; readonly key: string }
		| { readonly kind: 'same' }
		| { readonly kind: 'linking' };

	let phase = $state<Phase>({ kind: 'choose' });
	let error = $state('');
	let pasted = $state('');
	let blocked = $state(false);
	/** The key a link opened this page with, until the device's account has loaded. */
	let opened = $state<string | null>(null);

	const passkeys = typeof PublicKeyCredential !== 'undefined';

	onMount(async () => {
		blocked = (await getStore()) === null;
	});

	// A link opened here, or while here, brings its key in the fragment.
	$effect(() => {
		const fragment = page.url.hash.slice(1);
		if (!fragment) return;
		untrack(() => {
			// The key leaves the address bar and the history at once.
			replaceState(resolve('/account/link'), {});
			const key = keyIn(fragment);
			if (key) opened = key;
			else {
				error = 'This link is broken. Ask the other device for a new one.';
				phase = { kind: 'choose' };
			}
		});
	});

	$effect(() => {
		if (opened && session.account.kind !== 'loading') {
			offer(opened, true);
			opened = null;
		}
	});

	/** Links the key, after asking when the player did not just pick it here. */
	function offer(key: string, fromLink = false) {
		error = '';
		const account = session.account;
		if (account.kind === 'linked' && account.key === key) phase = { kind: 'same' };
		else if (account.kind === 'linked') phase = { kind: 'switch', key };
		else if (fromLink) phase = { kind: 'confirm', key };
		else void link(key);
	}

	async function link(key: string) {
		phase = { kind: 'linking' };
		try {
			await session.join(key);
			await goto(resolve('/settings'), { replaceState: true });
		} catch (failure) {
			error = errorText(failure);
			phase = { kind: 'choose' };
		}
	}

	function read(text: string, what: string) {
		const key = keyIn(text);
		if (key) offer(key);
		else {
			error = `That ${what} is not a caissa link or key.`;
			phase = { kind: 'choose' };
		}
	}

	function paste(event: SubmitEvent) {
		event.preventDefault();
		read(pasted, 'text');
	}

	async function usePasskey() {
		error = '';
		try {
			const signedIn = await session.signInWithPasskey();
			if (signedIn.kind === 'key') offer(signedIn.key);
			else if (signedIn.kind === 'unsupported')
				error = 'Passkeys do not work with this browser or password manager. Scan a code instead.';
			else if (signedIn.kind === 'unknown')
				error = 'No account on this server goes with that passkey.';
		} catch (failure) {
			error = errorText(failure);
		}
	}

	const done = () => goto(resolve('/settings'), { replaceState: true });
</script>

<Screen title="Link this device">
	{#if blocked}
		<p class="lead">This browser blocks storage, so this device cannot sync.</p>
	{:else if phase.kind === 'scanning'}
		<Scanner onscan={(text) => read(text, 'code')} oncancel={() => (phase = { kind: 'choose' })} />
	{:else if phase.kind === 'confirm'}
		<div class="card ask">
			<h2>Link this device?</h2>
			<p>Its games, puzzles and settings join your account and sync with your other devices.</p>
			<div class="actions">
				<Button variant="ghost" onclick={done}>Cancel</Button>
				<Button variant="primary" onclick={() => link(phase.kind === 'confirm' ? phase.key : '')}>
					Link
				</Button>
			</div>
		</div>
	{:else if phase.kind === 'switch'}
		<div class="card ask">
			<h2>Switch accounts?</h2>
			<p>
				This device syncs with another account. Switching adds its games, puzzles and settings to
				this one.
			</p>
			<div class="actions">
				<Button variant="ghost" onclick={() => (phase = { kind: 'choose' })}>Cancel</Button>
				<Button variant="primary" onclick={() => link(phase.kind === 'switch' ? phase.key : '')}>
					Switch
				</Button>
			</div>
		</div>
	{:else if phase.kind === 'same'}
		<div class="card ask">
			<h2>Already linked</h2>
			<p>This device already syncs with this account.</p>
			<div class="actions">
				<Button variant="primary" onclick={done}>Done</Button>
			</div>
		</div>
	{:else}
		<p class="lead">On a device that already syncs, open Settings › Account › Link a device.</p>
		<div class="ways">
			<Button
				variant="primary"
				size="lg"
				block
				icon="camera"
				disabled={phase.kind === 'linking'}
				onclick={() => {
					error = '';
					phase = { kind: 'scanning' };
				}}
			>
				Scan a code
			</Button>
			{#if passkeys}
				<Button size="lg" block icon="key" disabled={phase.kind === 'linking'} onclick={usePasskey}>
					Use a passkey
				</Button>
			{/if}
		</div>
		<p class="or">or paste a link or key</p>
		<form class="paste" onsubmit={paste}>
			<input
				class="field"
				type="text"
				placeholder="Link or key"
				aria-label="Link or key"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				bind:value={pasted}
			/>
			<Button type="submit" disabled={!pasted.trim() || phase.kind === 'linking'}>
				{phase.kind === 'linking' ? 'Linking' : 'Link'}
			</Button>
		</form>
	{/if}
	{#if error}<p class="error" role="alert">{error}</p>{/if}
</Screen>

<style>
	.lead {
		color: var(--text-muted);
		line-height: var(--leading-body);
	}

	.ways {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.or {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		color: var(--text-faint);
		font-size: var(--text-sm);
	}

	.or::before,
	.or::after {
		content: '';
		flex: 1;
		border-top: 1px solid var(--border-strong);
	}

	.paste {
		display: flex;
		gap: var(--space-2);
	}

	.field {
		flex: 1;
		min-width: 0;
		height: 2.75rem;
		padding: 0 var(--space-3);
		border: 0;
		border-radius: var(--radius-md);
		background: var(--surface-3);
		font-family: var(--font-mono);
		font-size: var(--text-md);
	}

	@media (min-width: 760px) {
		.field {
			height: 2.5rem;
		}
	}

	/* iOS zooms into a focused field set under 16px. */
	@media (max-width: 759px) {
		.field {
			font-size: var(--text-lg);
		}
	}

	.field:focus {
		outline: 2px solid var(--focus);
		outline-offset: 0;
	}

	.ask {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-5);
	}

	.ask p {
		color: var(--text-muted);
		line-height: var(--leading-body);
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-3);
	}

	.error {
		color: var(--warning);
		font-size: var(--text-sm);
	}
</style>
