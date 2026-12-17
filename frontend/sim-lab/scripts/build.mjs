// Builds dist/sim-lab.html: one self-contained file (code, styles and data inside) to open in
// a browser by double-clicking. Run: pnpm --filter @arena/sim-lab build
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const root = (p) => here(`../../../${p}`);

const bundle = await build({
  entryPoints: [here('../src/main.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome120',
  minify: true,
  write: false,
});
const js = bundle.outputFiles[0].text;
const data = {
  players: readFileSync(root('data/input/players.csv'), 'utf8'),
  teams: readFileSync(root('data/input/teams.csv'), 'utf8'),
  rates: JSON.parse(readFileSync(root('data/out/base-rates.json'), 'utf8')),
  roles: JSON.parse(readFileSync(root('data/out/role-ratings-v1.json'), 'utf8')).roles,
  builtAt: new Date().toISOString(),
};
const safeJson = JSON.stringify(data).replace(/</g, '\\u003c');
const html = readFileSync(here('../src/index.html'), 'utf8')
  .replace(
    '<!--DATA-->',
    () => `<script type="application/json" id="arena-data">${safeJson}</script>`,
  )
  .replace('<!--SCRIPT-->', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`);
mkdirSync(here('../dist'), { recursive: true });
writeFileSync(here('../dist/sim-lab.html'), html);
console.log(`wrote frontend/sim-lab/dist/sim-lab.html (${Math.round(html.length / 1024)} KB)`);
