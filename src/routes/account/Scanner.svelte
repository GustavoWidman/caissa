<script lang="ts">
	import { onMount } from 'svelte';
	import Button from '#lib/ui/Button.svelte';
	import { qrReader } from './scan.ts';

	interface Props {
		/** Called with the text of the first code read; the camera stops. */
		onscan: (text: string) => void;
		oncancel: () => void;
	}

	let { onscan, oncancel }: Props = $props();

	/** How often a frame is read while no code is found. */
	const EVERY_MS = 150;

	let video: HTMLVideoElement;
	let phase = $state<'starting' | 'scanning' | 'denied' | 'missing' | 'failed'>('starting');

	onMount(() => {
		let stream: MediaStream | undefined;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;

		void (async () => {
			try {
				stream = await navigator.mediaDevices.getUserMedia({
					video: { facingMode: 'environment' },
					audio: false
				});
			} catch (error) {
				const name = error instanceof DOMException ? error.name : '';
				phase =
					name === 'NotAllowedError'
						? 'denied'
						: name === 'NotFoundError' || name === 'OverconstrainedError'
							? 'missing'
							: 'failed';
				return;
			}
			if (stopped) return stream.getTracks().forEach((track) => track.stop());
			video.srcObject = stream;
			const [read] = await Promise.all([qrReader(), video.play()]);
			phase = 'scanning';
			const tick = async () => {
				if (stopped) return;
				const text = await read(video).catch(() => undefined);
				if (stopped) return;
				if (text) onscan(text);
				else timer = setTimeout(tick, EVERY_MS);
			};
			void tick();
		})().catch(() => (phase = 'failed'));

		return () => {
			stopped = true;
			clearTimeout(timer);
			stream?.getTracks().forEach((track) => track.stop());
		};
	});

	const MESSAGES = {
		starting: '',
		scanning: 'Point the camera at the code on your other device.',
		denied: 'caissa may not use the camera. Allow it in the browser’s settings, or paste a link.',
		missing: 'This device has no camera. Paste a link or key instead.',
		failed: 'The camera did not start. Paste a link or key instead.'
	} as const;
</script>

<div class="scanner">
	<div
		class="frame"
		class:live={phase === 'scanning'}
		hidden={phase !== 'starting' && phase !== 'scanning'}
	>
		<!-- svelte-ignore a11y_media_has_caption -->
		<video bind:this={video} playsinline muted aria-label="Camera"></video>
		<span class="target" aria-hidden="true">
			<span></span><span></span><span></span><span></span>
		</span>
	</div>
	<p class="message" class:warn={phase !== 'scanning'} role="status">{MESSAGES[phase]}</p>
	<Button block onclick={oncancel}>
		{phase === 'starting' || phase === 'scanning' ? 'Cancel' : 'Back'}
	</Button>
</div>

<style>
	.scanner {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.frame {
		position: relative;
		width: min(100%, 22rem);
		aspect-ratio: 1;
		align-self: center;
		border-radius: var(--radius-lg);
		background: var(--surface-3);
		overflow: hidden;
	}

	.frame[hidden] {
		display: none;
	}

	video {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		opacity: 0;
		transition: opacity var(--dur) var(--ease);
	}

	.live video {
		opacity: 1;
	}

	/* The square a code fills best, drawn by its corners. */
	.target {
		position: absolute;
		inset: 18%;
		opacity: 0;
		transition: opacity var(--dur) var(--ease);
	}

	.target > span {
		position: absolute;
		width: 1.75rem;
		height: 1.75rem;
		border: 0 solid var(--qr-light);
	}

	.target > :nth-child(1) {
		top: 0;
		left: 0;
		border-width: 3px 0 0 3px;
	}

	.target > :nth-child(2) {
		top: 0;
		right: 0;
		border-width: 3px 3px 0 0;
	}

	.target > :nth-child(3) {
		bottom: 0;
		left: 0;
		border-width: 0 0 3px 3px;
	}

	.target > :nth-child(4) {
		bottom: 0;
		right: 0;
		border-width: 0 3px 3px 0;
	}

	.live .target {
		opacity: 0.9;
	}

	.message {
		min-height: 1.45em;
		color: var(--text-muted);
		text-align: center;
	}

	.warn {
		color: var(--warning);
	}
</style>
