// Bundle assertion for the `catalog_quote` store app (plans/namez-business/
// PHASE7-DESIGN.md): on a finished `next build`, the storefront routes every
// store serves (home, product listing, product page, collection) must not
// carry the app. Static: reads `.next`, starts no server.
//
//   npx next build && node scripts/check-catalog-bundle.mjs [path to .next]
//
// For each of those routes, over everything its client-reference manifest
// names (the entry scripts and stylesheets of every segment, and the chunks
// of every client module the route can reference):
//
// 1. no client module of the app except the lazy boundaries, which hold
//    `next/dynamic` loaders and nothing else;
// 2. no module of `src/i18n/quoteRequest` and no label loader;
// 3. none of those files holds code or styles of the catalog blocks, the
//    request basket or the header islands (marker strings below), or a text
//    of the six locale files.
//
// The catalog code itself lives in chunks loaded on demand; the check fails
// when it cannot find it there, so a renamed marker cannot make it pass
// blindly. Accepted and only reported: the builder preview
// (`/builder-preview/[storeSlug]`, dashboard builder only) carries the
// server-safe wrappers and the six locale files (see lib/quoteRequest/labels.ts).

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const nextDir = resolve(process.argv[2] ?? join(here, '..', '.next'));
const srcDir = resolve(here, '..', 'src');

const STOREFRONT_ROUTES = {
  home: '/store/[storeSlug]/page',
  listing: '/store/[storeSlug]/products/page',
  product: '/store/[storeSlug]/products/[slug]/page',
  collection: '/store/[storeSlug]/collections/[...path]/page',
};
const BUILDER_PREVIEW = '/builder-preview/[storeSlug]/page';

/** Client files of the app a storefront route may reference: loaders only. */
const LAZY_BOUNDARIES = ['src/components/quoteRequest/sections/lazyCatalog.tsx', 'src/components/quoteRequest/AddToRequestLazy.tsx'];

/** A module path that belongs to the app (or to the supplier reads it shows). */
const APP_MODULE = /src\/(components\/quoteRequest|lib\/quoteRequest|lib\/supplierGo|i18n\/quoteRequest)\//;

/** Strings that only the app's own client code and styles contain. */
const CODE_MARKERS = {
  grid: 'data-cq-quantity',
  tiers: 'data-catalog-tiers',
  bands: 'LAST_NOT_OPEN',
  basketStore: 'ms-quote-basket:v1:',
  bar: 'data-quote-bar',
  headerBasket: 'data-catalog-basket',
  headerSearch: 'data-catalog-search',
  gridCss: '.cq-tile',
};

const failures = [];
const fail = (message) => failures.push(message);

if (!existsSync(join(nextDir, 'BUILD_ID'))) {
  console.error(`No finished build at ${nextDir}. Run \`npx next build\` first.`);
  process.exit(2);
}

// ── Label markers: texts of the six locale files, as a bundle may hold them ──

const asciiEscaped = (text) => text.replace(/[^\x20-\x7e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** The longest run of a text without characters a bundler would escape. */
function plainRun(text) {
  return text.split(/["'\\\n{}]/).sort((a, b) => b.length - a.length)[0].trim();
}

const labelMarkers = {};
for (const locale of ['en', 'ar', 'tr', 'de', 'fr', 'sv']) {
  const labels = JSON.parse(readFileSync(join(srcDir, 'i18n', 'quoteRequest', `${locale}.json`), 'utf8'));
  const runs = [labels.basket.intro, labels.grid.stockNote, labels.form.companiesOnly].map(plainRun).filter((run) => run.length >= 12);
  if (runs.length === 0) fail(`labels ${locale}: no usable marker text`);
  labelMarkers[locale] = [...new Set(runs.flatMap((run) => [run, asciiEscaped(run)]))];
}

// ── Reading the build ───────────────────────────────────────────────────────

function walk(dir, test, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, test, out);
    else if (test(name)) out.push(full);
  }
  return out;
}

const routes = {};
for (const file of walk(join(nextDir, 'server', 'app'), (name) => name.endsWith('_client-reference-manifest.js'))) {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.runInNewContext(readFileSync(file, 'utf8'), sandbox);
  for (const [route, manifest] of Object.entries(sandbox.__RSC_MANIFEST ?? {})) routes[route] = manifest;
}

/** `static/chunks/x.js` for every spelling a manifest uses. */
const staticPath = (chunk) => decodeURI(String(chunk)).replace(/^\/?(_next\/)?/, '');

const textCache = new Map();
function chunkText(path) {
  if (!textCache.has(path)) {
    const file = join(nextDir, path);
    textCache.set(path, existsSync(file) ? readFileSync(file, 'utf8') : null);
  }
  return textCache.get(path);
}

const modulePath = (id) => id.replace(/\\/g, '/').replace(/^.*?(?=src\/)/, '').replace(/ <module evaluation>$/, '');

function readRoute(route) {
  const manifest = routes[route];
  if (!manifest) return null;
  const entryJs = new Set();
  const entryCss = new Set();
  const moduleChunks = new Set();
  for (const files of Object.values(manifest.entryJSFiles ?? {})) for (const f of files) entryJs.add(staticPath(f));
  for (const files of Object.values(manifest.entryCSSFiles ?? {})) for (const f of files) entryCss.add(staticPath(typeof f === 'string' ? f : f.path));
  const modules = new Set();
  for (const [id, mod] of Object.entries(manifest.clientModules ?? {})) {
    modules.add(modulePath(id));
    for (const chunk of mod.chunks ?? []) if (typeof chunk === 'string' && /\.(js|css)$/.test(chunk)) moduleChunks.add(staticPath(chunk));
  }
  const files = new Set([...entryJs, ...entryCss, ...moduleChunks]);
  const bytes = (set) => [...set].reduce((sum, path) => sum + (existsSync(join(nextDir, path)) ? statSync(join(nextDir, path)).size : 0), 0);
  return { modules: [...modules], files: [...files], entryJs: entryJs.size, entryJsBytes: bytes(entryJs), entryCssBytes: bytes(entryCss), allBytes: bytes(files) };
}

/** Which markers a set of files holds: `{ marker name: [file, ...] }`. */
function holders(files) {
  const found = {};
  for (const path of files) {
    const text = chunkText(path);
    if (text === null) continue;
    for (const [name, marker] of Object.entries(CODE_MARKERS)) if (text.includes(marker)) (found[`code:${name}`] ??= []).push(path);
    for (const [locale, markers] of Object.entries(labelMarkers)) if (markers.some((m) => text.includes(m))) (found[`labels:${locale}`] ??= []).push(path);
  }
  return found;
}

// ── The storefront routes ───────────────────────────────────────────────────

const report = {};
for (const [name, route] of Object.entries(STOREFRONT_ROUTES)) {
  const read = readRoute(route);
  if (!read) {
    fail(`${name}: route ${route} is not in the build`);
    continue;
  }
  if (read.files.length === 0 || read.modules.length === 0) fail(`${name}: the manifest of ${route} names no files (the check would be blind)`);
  const missing = read.files.filter((path) => chunkText(path) === null);
  if (missing.length) fail(`${name}: files named by the manifest are not on disk: ${missing.join(', ')}`);

  const appModules = read.modules.filter((path) => APP_MODULE.test(path));
  const beyond = appModules.filter((path) => !LAZY_BOUNDARIES.includes(path));
  if (beyond.length) fail(`${name}: client modules of the app beyond the lazy boundaries: ${beyond.join(', ')}`);
  const labelModules = read.modules.filter((path) => /src\/i18n\/quoteRequest\/|src\/lib\/quoteRequest\/labels/.test(path));
  if (labelModules.length) fail(`${name}: label modules in the route manifest: ${labelModules.join(', ')}`);

  const held = holders(read.files);
  for (const [marker, files] of Object.entries(held)) fail(`${name}: ${marker} found in ${files.join(', ')}`);
  report[name] = { route, files: read.files.length, entryJsFiles: read.entryJs, entryJsBytes: read.entryJsBytes, entryCssBytes: read.entryCssBytes, appModules };
}

// ── Not blind: the app's code and texts are in the build, elsewhere ─────────

const allStatic = walk(join(nextDir, 'static'), (name) => /\.(js|css)$/.test(name)).map((full) => relative(nextDir, full).replace(/\\/g, '/'));
const everywhere = holders(allStatic);
for (const name of Object.keys(CODE_MARKERS)) {
  if (!everywhere[`code:${name}`]) fail(`marker "${name}" (${CODE_MARKERS[name]}) is in no chunk of the build: update the marker list`);
}
const preview = readRoute(BUILDER_PREVIEW);
const previewHeld = preview ? holders(preview.files) : {};
for (const locale of Object.keys(labelMarkers)) {
  // The builder preview is the one client bundle with the locale files; if
  // the markers are not even there, they no longer match what a bundle holds.
  if (!everywhere[`labels:${locale}`]) fail(`labels ${locale}: the marker texts are in no chunk of the build (not even the builder preview): the label check is blind`);
}

// ── Output ──────────────────────────────────────────────────────────────────

console.log(`build ${readFileSync(join(nextDir, 'BUILD_ID'), 'utf8').trim()} at ${nextDir}`);
for (const [name, r] of Object.entries(report)) {
  console.log(`${name.padEnd(10)} ${r.route}: ${r.files} files named; entry JS ${r.entryJsFiles} files ${r.entryJsBytes} bytes, entry CSS ${r.entryCssBytes} bytes; app modules: ${r.appModules.join(', ') || 'none'}`);
}
const lazy = Object.entries(everywhere)
  .filter(([marker]) => marker.startsWith('code:'))
  .map(([marker, files]) => `${marker.slice(5)}=${files.length}`);
console.log(`catalog code is in on-demand chunks: ${lazy.join(' ')}`);
if (preview) {
  const kinds = Object.keys(previewHeld).sort();
  console.log(`builder preview (accepted, dashboard builder only): entry JS ${preview.entryJsBytes} bytes; holds ${kinds.join(', ') || 'nothing of the app'}`);
} else {
  console.log('builder preview: route not in the build');
}

if (failures.length) {
  console.error(`\nFAILED (${failures.length}):`);
  for (const message of failures) console.error(` - ${message}`);
  process.exit(1);
}
console.log('\nOK: no storefront route references the catalog code or the quoteRequest locale files.');
