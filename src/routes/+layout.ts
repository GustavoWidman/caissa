import { initSettings } from '#lib/store/settings.svelte.ts';

export const ssr = false;
export const prerender = false;

/** Saved settings load before the first render, so the board and theme never flash defaults. */
export async function load() {
	await initSettings().catch(() => undefined);
}
