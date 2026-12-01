import base from '../vite.config.ts';

/**
 * The production preview without the isolation headers, like a static host that cannot set
 * them, so the end-to-end tests prove the service worker provides isolation on its own.
 */
export default { ...base, preview: { ...base.preview, headers: {} } };
