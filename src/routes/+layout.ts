import { initSettings } from '#lib/store/settings.svelte.ts';

export const ssr = false;
export const prerender = false;

export async function load() {
	await initSettings().catch(() => undefined);
}
