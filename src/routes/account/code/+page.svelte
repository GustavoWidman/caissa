<script lang="ts">
	import { resolve } from '$app/paths';
	import { syncLink } from '#lib/sync/keys.ts';
	import { session } from '#lib/sync/session.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import { qrCode } from '../qr.ts';
	import Screen from '../Screen.svelte';

	const key = $derived(session.account.kind === 'linked' ? session.account.key : null);
	const link = $derived(key && syncLink(location.origin, key));
	const code = $derived(link && qrCode(link));
	/** The link as it reads in its row, without the key. */
	const shownLink = $derived(link?.replace(/^https?:\/\//, '').replace(/#.*$/, '#…'));

	let copied = $state<'link' | 'key' | null>(null);
	const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

	async function copy(what: 'link' | 'key') {
		const text = what === 'link' ? link : key;
		if (!text) return;
		try {
			await navigator.clipboard.writeText(text);
			copied = what;
			setTimeout(() => (copied = null), 2000);
		} catch {
			copied = null;
		}
	}

	function share() {
		if (link) void navigator.share({ title: 'caissa', url: link }).catch(() => {});
	}
</script>

<Screen title="Link a device">
	{#if key && link && code}
		<p class="lead">
			On the other device, open caissa, go to Settings › Account › Link this device, and scan this
			code.
		</p>
		<figure class="code">
			<svg
				viewBox="-3 -3 {code.size + 6} {code.size + 6}"
				role="img"
				aria-label="QR code of the link"
				shape-rendering="crispEdges"
			>
				<rect x="-3" y="-3" width={code.size + 6} height={code.size + 6} class="ground" />
				<path d={code.path} class="modules" />
			</svg>
		</figure>
		<div class="group">
			<div class="row">
				<span class="text">
					<span>Link</span>
					<span class="value mono">{shownLink}</span>
				</span>
				<span class="buttons">
					{#if canShare}
						<Button size="sm" icon="share" onclick={share}>Share</Button>
					{/if}
					<Button
						size="sm"
						icon={copied === 'link' ? 'check' : 'copy'}
						onclick={() => copy('link')}
					>
						{copied === 'link' ? 'Copied' : 'Copy'}
					</Button>
				</span>
			</div>
			<div class="row">
				<span class="text">
					<span>Key</span>
					<span class="value mono key" data-testid="sync-key">{key}</span>
				</span>
				<Button size="sm" icon={copied === 'key' ? 'check' : 'copy'} onclick={() => copy('key')}>
					{copied === 'key' ? 'Copied' : 'Copy'}
				</Button>
			</div>
		</div>
		<p class="note">Anyone with this code, link or key can open and change your games.</p>
	{:else if session.account.kind === 'signed-out'}
		<p class="lead">This device does not sync.</p>
		<Button href={resolve('/settings')}>Settings</Button>
	{/if}
</Screen>

<style>
	.lead {
		color: var(--text-muted);
		line-height: var(--leading-body);
	}

	.code {
		margin: 0;
		align-self: center;
		width: min(100%, 18rem);
	}

	.code svg {
		display: block;
		width: 100%;
		height: auto;
		border-radius: var(--radius-lg);
	}

	.ground {
		fill: var(--qr-light);
	}

	.modules {
		fill: var(--qr-dark);
	}

	.group {
		display: flex;
		flex-direction: column;
		padding: 0 var(--space-4);
		border-radius: var(--radius-lg);
		background: var(--surface);
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		min-height: 3rem;
		padding: var(--space-3) 0;
	}

	.row + .row {
		border-top: 1px solid var(--border);
	}

	.text {
		flex: 1 1 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.value {
		color: var(--text-muted);
		font-size: var(--text-sm);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mono {
		font-family: var(--font-mono);
	}

	/* The key breaks anywhere, so all 43 characters show. */
	.key {
		white-space: normal;
		overflow-wrap: anywhere;
		-webkit-user-select: all;
		user-select: all;
	}

	.buttons {
		display: flex;
		gap: var(--space-2);
	}

	.note {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}
</style>
