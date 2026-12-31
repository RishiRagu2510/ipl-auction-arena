// The 3D page's first-load download (ROADMAP P6-01 "first-load download within budget"; owner
// decision 19 December 2026: at most 5 MB, compressed). Run after `vite build`: adds up, gzipped,
// everything a first visit to /spike downloads: the page, the app's entry code and styles, the
// lazy 3D chunks, and the 3D models. Exits 1 if over.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET = 5_000_000;
const dist = new URL('../dist/', import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8'));
const files = new Set(['index.html']);
const add = (key) => {
  const e = manifest[key];
  if (!e || files.has(e.file)) return;
  files.add(e.file);
  for (const c of e.css ?? []) files.add(c);
  for (const i of e.imports ?? []) add(i);
};
add('index.html');
const game = Object.keys(manifest).find((k) => manifest[k].src?.endsWith('game-3d/src/index.ts'));
if (!game) throw new Error('the 3D chunk is not in the build');
add(game);
// The test page itself is a chunk of its own.
for (const i of manifest[game].dynamicImports ?? []) add(i);
for (const f of readdirSync(join(dist, '3d'))) files.add(`3d/${f}`);

const rows = [...files].map((f) => {
  const raw = readFileSync(join(dist, f));
  return { file: f, raw: raw.length, gzip: gzipSync(raw, { level: 9 }).length };
});
rows.sort((a, b) => b.gzip - a.gzip);
const kb = (n) => `${(n / 1000).toFixed(1)} KB`;
for (const r of rows) console.log(`${kb(r.gzip).padStart(10)}  (${kb(r.raw)} raw)  ${r.file}`);
const total = rows.reduce((s, r) => s + r.gzip, 0);
console.log(
  `\nFirst load of /spike: ${(total / 1e6).toFixed(2)} MB gzipped, budget ${(BUDGET / 1e6).toFixed(0)} MB`,
);
if (total > BUDGET) {
  console.error('Over the budget.');
  process.exit(1);
}
