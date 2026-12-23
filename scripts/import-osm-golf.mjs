#!/usr/bin/env node
/**
 * Loads our own copy of OpenStreetMap's golf features, which `course-geometry` reads
 * (gps-and-social-spec.md A1, "Our own copy"). Run it again about every three months.
 *
 *   brew install osmium-tool
 *   curl -LO https://download.geofabrik.de/north-america/us-latest.osm.pbf    # 12 GB
 *
 *   node scripts/import-osm-golf.mjs us-latest.osm.pbf                         # build, report the size
 *   node --env-file=.env scripts/import-osm-golf.mjs us-latest.osm.pbf --upload
 *
 * Each run replaces the whole copy, so to cover more countries name every extract at once.
 * `--upload` needs SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and
 * SUPABASE_SERVICE_ROLE_KEY, and prints where it is uploading. `--force` allows a copy
 * much smaller than the one it replaces.
 *
 * Data © OpenStreetMap contributors, ODbL.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

// Part of supabase-js. The whole client won't start on Node 20, which has no WebSocket.
import { StorageClient } from '@supabase/storage-js';
import ts from 'typescript';

// The tile format is defined once, in the Edge Function's own TypeScript.
const require = createRequire(import.meta.url);
require.extensions['.ts'] = (module, file) => {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, file);
};
const { encodeTile, tileKeysFor, tilePath, GOLF_KINDS, KEPT_TAGS, MANIFEST_PATH, TILE_BUCKET } = require(
  fileURLToPath(new URL('../supabase/functions/course-geometry/tiles.ts', import.meta.url)),
);

/** A new copy with fewer squares than this share of the old one is taken for a mistake. */
const MIN_KEPT_SHARE = 0.9;
const UPLOADS_AT_ONCE = 12;

const args = process.argv.slice(2);
const upload = args.includes('--upload');
const force = args.includes('--force');
const extracts = args.filter((a) => !a.startsWith('--'));
if (extracts.length === 0) {
  console.error('Usage: node scripts/import-osm-golf.mjs <extract.osm.pbf>... [--upload] [--force]');
  process.exit(1);
}

// --- reading -------------------------------------------------------------------

function run(command, commandArgs, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { stdio: ['ignore', 'pipe', 'inherit'] });
    const lines = createInterface({ input: child.stdout });
    let failure = null;
    lines.on('line', (line) => {
      try {
        onLine?.(line);
      } catch (e) {
        failure ??= e;
      }
    });
    const closed = new Promise((done) => lines.on('close', done));
    child.on('error', reject);
    child.on('close', async (code) => {
      await closed;
      if (failure) reject(failure);
      else if (code !== 0) reject(new Error(`${command} exited with ${code}`));
      else resolve();
    });
  });
}

/** OPL, osmium's text format, writes awkward characters as %hex%. */
const unescape = (s) => s.replace(/%([0-9a-f]+)%/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));

function parseTags(field) {
  const tags = {};
  for (const pair of field.split(',')) {
    const at = pair.indexOf('=');
    const key = unescape(pair.slice(0, at));
    if (at > 0 && KEPT_TAGS.includes(key)) tags[key] = unescape(pair.slice(at + 1));
  }
  return tags;
}

/** `n123x-118.1y34.1,n124x…` → points. A node missing from the extract has no x/y. */
function parsePoints(field) {
  if (!field) return [];
  return field.split(',').flatMap((node) => {
    const m = /^n\d+x(-?[\d.]+)y(-?[\d.]+)$/.exec(node);
    return m ? [{ lat: Number(m[2]), lon: Number(m[1]) }] : [];
  });
}

/** Every golf feature in one extract, added to `elements` by "type/id". */
async function readExtract(file, elements, workDir) {
  const filtered = join(workDir, 'golf.osm.pbf');
  const located = join(workDir, 'golf-located.osm.pbf');
  // Keeps each match and everything it refers to: a way's nodes, a relation's ways.
  await run('osmium', ['tags-filter', '--no-progress', '--overwrite', '-o', filtered, file, `nwr/golf=${GOLF_KINDS.join(',')}`]);
  await run('osmium', ['add-locations-to-ways', '--no-progress', '--overwrite', '-o', located, filtered]);

  const wayPoints = new Map();
  const relations = [];
  await run('osmium', ['cat', '--no-progress', '-f', 'opl,locations_on_ways=true', located], (line) => {
    const fields = {};
    for (const part of line.split(' ')) fields[part[0]] ??= part.slice(1);
    const id = Number(line.slice(1, line.indexOf(' ')));
    const tags = parseTags(fields.T ?? '');
    const wanted = GOLF_KINDS.includes(tags.golf);
    if (line[0] === 'n' && wanted && fields.x && fields.y) {
      elements.set(`node/${id}`, { type: 'node', id, tags, lat: Number(fields.y), lon: Number(fields.x) });
    } else if (line[0] === 'w') {
      const geometry = parsePoints(fields.N);
      wayPoints.set(id, geometry);
      if (wanted && geometry.length > 0) elements.set(`way/${id}`, { type: 'way', id, tags, geometry });
    } else if (line[0] === 'r' && wanted) {
      relations.push({ id, tags, members: fields.M ?? '' });
    }
  });

  // Relations come last in the file, but their ways are only all known now.
  for (const { id, tags, members } of relations) {
    const ways = members.split(',').flatMap((member) => {
      const m = /^w(\d+)@(.*)$/.exec(member);
      const geometry = m && wayPoints.get(Number(m[1]));
      return geometry?.length ? [{ type: 'way', ref: Number(m[1]), role: unescape(m[2]), geometry }] : [];
    });
    if (ways.length > 0) elements.set(`relation/${id}`, { type: 'relation', id, tags, members: ways });
  }
}

async function dataDate(file) {
  let date = '';
  await run('osmium', ['fileinfo', '-g', 'header.option.osmosis_replication_timestamp', file], (line) => {
    date ||= line.trim();
  });
  return date || new Date().toISOString();
}

// --- building ------------------------------------------------------------------

async function build() {
  const workDir = mkdtempSync(join(tmpdir(), 'osm-golf-'));
  const elements = new Map();
  const dates = [];
  try {
    for (const file of extracts) {
      console.log(`Reading ${file}`);
      dates.push(await dataDate(file));
      await readExtract(file, elements, workDir);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  const byTile = new Map();
  const counts = {};
  for (const el of elements.values()) {
    const kind = `${el.tags.golf} (${el.type})`;
    counts[kind] = (counts[kind] ?? 0) + 1;
    for (const key of tileKeysFor(el)) {
      if (!byTile.has(key)) byTile.set(key, []);
      byTile.get(key).push(el);
    }
  }

  const files = new Map();
  const manifest = { data_date: dates.sort()[0], tiles: {} };
  let bytes = 0;
  let largest = 0;
  for (const key of [...byTile.keys()].sort()) {
    // Sorted, so a square nobody edited hashes the same next time.
    const inTile = byTile.get(key).sort((a, b) => a.type.localeCompare(b.type) || a.id - b.id);
    const text = encodeTile(inTile);
    const body = gzipSync(text, { level: 9 });
    files.set(key, body);
    manifest.tiles[key] = createHash('sha256').update(text).digest('hex').slice(0, 16);
    bytes += body.length;
    largest = Math.max(largest, body.length);
  }

  const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
  console.table(counts);
  console.log(`${elements.size} features from ${manifest.data_date}`);
  console.log(`${files.size} tiles, ${mb(bytes)} in all, largest ${mb(largest)}, manifest ${mb(JSON.stringify(manifest).length)}`);
  // Without hole lines nothing can be matched, however much else was read.
  if (!counts['hole (way)']) throw new Error('No hole lines found.');
  return { files, manifest };
}

// --- uploading -----------------------------------------------------------------

async function put(bucket, path, body, contentType) {
  for (let attempt = 1; ; attempt++) {
    const { error } = await bucket.upload(path, body, { upsert: true, contentType });
    if (!error) return;
    if (attempt === 4) throw new Error(`${path}: ${error.message}`);
    await new Promise((r) => setTimeout(r, attempt * 1000));
  }
}

/** The manifest there now, or null before the first upload. Anything else is an error. */
async function currentManifest(bucket) {
  const { data: listed, error } = await bucket.list('', { search: MANIFEST_PATH });
  if (error) throw new Error(`Couldn't read the ${TILE_BUCKET} bucket: ${error.message}`);
  if (!listed.some((f) => f.name === MANIFEST_PATH)) return null;
  const { data, error: readError } = await bucket.download(MANIFEST_PATH);
  if (readError) throw readError;
  return JSON.parse(await data.text());
}

async function uploadAll({ files, manifest }, url, key) {
  console.log(`Uploading to ${url}`);
  const storage = new StorageClient(`${url}/storage/v1`, { apikey: key, Authorization: `Bearer ${key}` });
  const { error: bucketError } = await storage.getBucket(TILE_BUCKET);
  if (bucketError) throw new Error(`No ${TILE_BUCKET} bucket (${bucketError.message}). Apply its migration first.`);
  const bucket = storage.from(TILE_BUCKET);

  const old = (await currentManifest(bucket))?.tiles ?? {};
  const oldKeys = Object.keys(old);
  if (!force && files.size < oldKeys.length * MIN_KEPT_SHARE) {
    throw new Error(`This copy has ${files.size} tiles and the current one ${oldKeys.length}. Pass --force if that's right.`);
  }

  const changed = [...files.keys()].filter((k) => old[k] !== manifest.tiles[k]);
  const queue = [...changed];
  await Promise.all(
    Array.from({ length: UPLOADS_AT_ONCE }, async () => {
      for (let k = queue.pop(); k !== undefined; k = queue.pop()) {
        await put(bucket, tilePath(k), files.get(k), 'application/gzip');
      }
    }),
  );
  // New tiles, then the manifest naming them, then the old ones: whenever this stops,
  // every tile the manifest names is there.
  await put(bucket, MANIFEST_PATH, JSON.stringify(manifest), 'application/json');
  const gone = oldKeys.filter((k) => !files.has(k));
  for (let i = 0; i < gone.length; i += 500) {
    const { error } = await bucket.remove(gone.slice(i, i + 500).map(tilePath));
    if (error) throw error;
  }
  console.log(`${changed.length} tiles uploaded, ${files.size - changed.length} unchanged, ${gone.length} removed.`);
}

const url = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (upload && (!url || !key)) {
  console.error('--upload needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const built = await build();
if (upload) await uploadAll(built, url, key);
