/** The prefix of every cache caissa's service worker owns. */
export const CACHE_PREFIX = 'caissa-';

/**
 * The cache of files fetched on first use, which outlives builds: Maia and the puzzle shards.
 * Entries are keyed by pathname, so the service worker and a page find each other's.
 */
export const LAZY_CACHE = `${CACHE_PREFIX}lazy`;
