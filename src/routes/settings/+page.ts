import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/** Settings live in More, split into screens of their own. */
export function load() {
	redirect(308, resolve('/more'));
}
