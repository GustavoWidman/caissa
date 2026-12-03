/**
 * Builds the puzzle set from the Lichess puzzle database (CC0): one shard per 100-point rating
 * band under static/lichess-puzzles/, and src/lib/puzzles/catalog.json, which lists the shards,
 * the themes and how many puzzles of each theme every shard holds.
 *
 * The database is a zstd CSV of about 6 million puzzles, 300 MB compressed. It is downloaded
 * once into a cache directory outside the repository, `$XDG_CACHE_HOME/caissa` or
 * `~/.cache/caissa`, or read from the path given as the first argument. The same file always
 * gives the same output: every choice below is a sort on fixed fields and a hash of the id.
 *
 * Which puzzles: a puzzle's rating has to be settled and the puzzle liked by the people who
 * played it. Three tiers say how sure that is (TIERS). Each band takes its puzzles from the
 * best tier first, and within a tier in the order of a hash of their ids, a fixed draw that
 * keeps the mix of themes the database has. Before that fill, each theme gets up to
 * THEME_QUOTA puzzles of its own in every band where the tiers have that many, so that training
 * a rare theme, such as underpromotion, finds puzzles near any rating.
 *
 * Rerun with `bun scripts/puzzles.ts`. The output is committed; the build does not fetch.
 */
import { createHash } from 'node:crypto';
import {
	createReadStream,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync
} from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { brotliCompressSync, constants, createZstdDecompress, gzipSync } from 'node:zlib';
import { isUci, parseFenText, play } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';

const SOURCE = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const ROOT = resolve(import.meta.dirname, '..');
const SHARDS = join(ROOT, 'static/lichess-puzzles');
const CATALOG = join(ROOT, 'src/lib/puzzles/catalog.json');

/** The bands' lower edges: 400 to 2900, each 100 points wide. */
const BANDS = Array.from({ length: 26 }, (_, i) => 400 + 100 * i);
const BAND_WIDTH = 100;
/** Puzzles per band. */
const PER_BAND = 2000;
/** Puzzles each theme gets in a band before the fill, where the tiers have them. */
const THEME_QUOTA = 40;

/**
 * Strictest first. RatingDeviation is the Glicko deviation of the puzzle's rating, which starts
 * at 500 and settles near 75 for a well-played puzzle. Popularity runs from -100, everyone voted
 * it down, to 100, everyone voted it up.
 */
const TIERS = [
	{ deviation: 80, popularity: 90, plays: 1000 },
	{ deviation: 90, popularity: 85, plays: 300 },
	{ deviation: 100, popularity: 80, plays: 100 }
] as const;

interface Row {
	readonly id: string;
	readonly fen: string;
	readonly moves: string;
	readonly rating: number;
	readonly deviation: number;
	readonly themes: readonly string[];
	/** Tier, then the hash of the id: the order a band takes its puzzles in. */
	readonly key: number;
}

function cacheDir(): string {
	return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'caissa');
}

/** The database's path, downloaded first when it is not there, and the snapshot it is. */
async function database(): Promise<{ path: string; snapshot: string }> {
	const given = process.argv[2];
	if (given) return { path: given, snapshot: new Date(statSync(given).mtimeMs).toISOString() };
	const dir = cacheDir();
	const path = join(dir, 'lichess_db_puzzle.csv.zst');
	const meta = `${path}.json`;
	if (!existsSync(path)) {
		mkdirSync(dir, { recursive: true });
		console.log(`downloading ${SOURCE} into ${dir}`);
		const res = await fetch(SOURCE);
		if (!res.ok) throw new Error(`${SOURCE}: HTTP ${res.status}`);
		const part = `${path}.part`;
		await Bun.write(part, res);
		renameSync(part, path);
		const lastModified = res.headers.get('last-modified') ?? new Date().toUTCString();
		writeFileSync(meta, JSON.stringify({ lastModified, etag: res.headers.get('etag') }));
	}
	const saved = existsSync(meta)
		? (JSON.parse(readFileSync(meta, 'utf8')) as { lastModified: string })
		: { lastModified: new Date(statSync(path).mtimeMs).toUTCString() };
	return { path, snapshot: new Date(saved.lastModified).toISOString() };
}

/** FNV-1a, 32 bits: a fixed, evenly spread order over the ids. */
function hash(text: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
	return h >>> 0;
}

function tierOf(deviation: number, popularity: number, plays: number): number {
	return TIERS.findIndex(
		(t) => deviation <= t.deviation && popularity >= t.popularity && plays >= t.plays
	);
}

/** The `limit` smallest keys pushed, kept by sorting now and then rather than all at once. */
class Best {
	#rows: Row[] = [];
	constructor(readonly limit: number) {}
	push(row: Row) {
		this.#rows.push(row);
		if (this.#rows.length >= 2 * this.limit) this.#trim();
	}
	#trim() {
		this.#rows.sort((a, b) => a.key - b.key);
		this.#rows.length = Math.min(this.#rows.length, this.limit);
	}
	get rows(): readonly Row[] {
		this.#trim();
		return this.#rows;
	}
}

function parseRow(line: string, tier: number): Row {
	const [id = '', fen = '', moves = '', rating, deviation, , , themes = ''] = line.split(',');
	return {
		id,
		fen,
		moves,
		rating: Number(rating),
		deviation: Number(deviation),
		themes: themes.split(' ').filter(Boolean),
		key: tier * 2 ** 32 + hash(id)
	};
}

/** The puzzle with its FEN as the app writes it, if the position is legal and its moves play out. */
function playable(row: Row): Row | undefined {
	const fen = parseFenText(row.fen);
	const moves = row.moves.split(' ');
	if (!fen || moves.length < 2 || !moves.every(isUci)) return undefined;
	try {
		moves.reduce<Fen>((at, uci) => play(at, uci as Uci), fen);
		return { ...row, fen };
	} catch {
		return undefined;
	}
}

const { path, snapshot } = await database();
console.log(`reading ${path} (snapshot ${snapshot.slice(0, 10)})`);

const overall = new Map<number, Best>(BANDS.map((b) => [b, new Best(PER_BAND)]));
const byTheme = new Map<string, Best>();
let total = 0;
let eligible = 0;

const lines = createInterface({ input: createReadStream(path).pipe(createZstdDecompress()) });
let header = true;
for await (const line of lines) {
	if (header) {
		if (!line.startsWith('PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes'))
			throw new Error(`unexpected header: ${line}`);
		header = false;
		continue;
	}
	total++;
	const fields = line.split(',', 7);
	const band = Math.floor(Number(fields[3]) / BAND_WIDTH) * BAND_WIDTH;
	if (!overall.has(band)) continue;
	const tier = tierOf(Number(fields[4]), Number(fields[5]), Number(fields[6]));
	if (tier < 0) continue;
	const row = parseRow(line, tier);
	eligible++;
	overall.get(band)!.push(row);
	for (const theme of row.themes) {
		const key = `${band} ${theme}`;
		let best = byTheme.get(key);
		if (!best) byTheme.set(key, (best = new Best(THEME_QUOTA)));
		best.push(row);
	}
}

const themes = [...new Set([...byTheme.keys()].map((k) => k.split(' ')[1]!))].sort();
const themeIndex = new Map(themes.map((t, i) => [t, i]));

let unplayable = 0;

/**
 * Each theme's quota first, rarest theme first, then the band's order up to PER_BAND. A puzzle
 * whose moves do not play out is skipped rather than shipped.
 */
function select(band: number): Row[] {
	const chosen = new Map<string, Row>();
	const take = (row: Row) => {
		if (chosen.has(row.id)) return false;
		const checked = playable(row);
		if (!checked) unplayable++;
		else chosen.set(row.id, checked);
		return !!checked;
	};
	const quotas = themes
		.map((theme) => ({ theme, rows: byTheme.get(`${band} ${theme}`)?.rows ?? [] }))
		.sort((a, b) => a.rows.length - b.rows.length || a.theme.localeCompare(b.theme));
	for (const { theme, rows } of quotas) {
		let have = [...chosen.values()].filter((r) => r.themes.includes(theme)).length;
		for (const row of rows) {
			if (have >= THEME_QUOTA) break;
			if (take(row)) have++;
		}
	}
	for (const row of overall.get(band)!.rows) {
		if (chosen.size >= PER_BAND) break;
		take(row);
	}
	return [...chosen.values()].sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));
}

// The shards of an earlier run go; the licence beside them is written by hand and stays.
mkdirSync(SHARDS, { recursive: true });
for (const name of readdirSync(SHARDS)) if (name.endsWith('.json')) rmSync(join(SHARDS, name));

const bands: {
	min: number;
	max: number;
	file: string;
	count: number;
	bytes: number;
	themes: number[];
}[] = [];
let sizes = { raw: 0, gzip: 0, brotli: 0, puzzles: 0 };
const tiersUsed = [0, 0, 0];
console.log('band   puzzles  tier1 tier2 tier3      raw     gzip   brotli');
for (const band of BANDS) {
	const rows = select(band);
	const puzzles = rows.map((r) => [
		r.id,
		r.fen,
		r.moves,
		r.rating,
		r.deviation,
		r.themes.map((t) => themeIndex.get(t)!)
	]);
	const text = JSON.stringify({ puzzles });
	const digest = createHash('sha256').update(text).digest('hex').slice(0, 8);
	const file = `${String(band).padStart(4, '0')}-${digest}.json`;
	writeFileSync(join(SHARDS, file), text);
	const counts = new Array<number>(themes.length).fill(0);
	for (const r of rows) for (const t of r.themes) counts[themeIndex.get(t)!]!++;
	const raw = Buffer.byteLength(text);
	bands.push({
		min: band,
		max: band + BAND_WIDTH,
		file,
		count: rows.length,
		bytes: raw,
		themes: counts
	});
	const gzip = gzipSync(text, { level: 9 }).length;
	const brotli = brotliCompressSync(text, {
		params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw }
	}).length;
	sizes = {
		raw: sizes.raw + raw,
		gzip: sizes.gzip + gzip,
		brotli: sizes.brotli + brotli,
		puzzles: sizes.puzzles + rows.length
	};
	const tiers = [0, 1, 2].map((t) => rows.filter((r) => Math.floor(r.key / 2 ** 32) === t).length);
	tiers.forEach((n, i) => (tiersUsed[i]! += n));
	const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`.padStart(8);
	console.log(
		`${String(band).padStart(4)}   ${String(rows.length).padStart(7)}  ${tiers.map((n) => String(n).padStart(5)).join(' ')}  ${kb(raw)} ${kb(gzip)} ${kb(brotli)}`
	);
}

const catalog = {
	source: {
		name: 'Lichess puzzle database',
		url: 'https://database.lichess.org/#puzzles',
		license: 'CC0-1.0',
		snapshot: snapshot.slice(0, 10),
		puzzles: total
	},
	themes,
	bands
};
writeFileSync(CATALOG, `${JSON.stringify(catalog)}\n`);

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(2)} MB`;
console.log(
	`${sizes.puzzles} puzzles of ${total} (${eligible} eligible): ${mb(sizes.raw)} raw, ${mb(sizes.gzip)} gzip, ${mb(sizes.brotli)} brotli`
);
console.log(`by tier: ${tiersUsed.join(', ')}; ${unplayable} skipped as unplayable`);
const thin = themes
	.map((t, i) => ({ t, n: bands.map((b) => b.themes[i]!) }))
	.map(({ t, n }) => `${t} ${n.reduce((a, b) => a + b, 0)} (${Math.min(...n)}-${Math.max(...n)})`);
console.log(`themes, total (fewest-most per band):\n  ${thin.join('\n  ')}`);
console.log(`-> ${SHARDS}, ${CATALOG}`);
