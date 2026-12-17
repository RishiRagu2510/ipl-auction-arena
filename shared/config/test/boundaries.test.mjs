import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkBoundaries, findImports } from '../boundaries/check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const cli = path.resolve(here, '../boundaries/cli.mjs');

/** Fixture workspaces: package folders and source files only (no data). */
const roots = [];
function workspace(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'arena-boundaries-'));
  roots.push(root);
  const pkgDirs = {
    '@arena/rules': 'shared/rules',
    '@arena/sim-engine': 'shared/sim-engine',
    '@arena/cricket-physics': 'shared/cricket-physics',
    '@arena/contracts': 'shared/contracts',
    '@arena/config': 'shared/config',
    '@arena/ui': 'frontend/ui',
    '@arena/sdk': 'frontend/sdk',
    '@arena/game-3d': 'frontend/game-3d',
    '@arena/web': 'frontend/web',
    '@arena/auction': 'backend/modules/auction',
    '@arena/league': 'backend/modules/league',
    '@arena/server': 'backend/server',
    '@arena/rules-lab': 'tools/rules-lab',
  };
  for (const [name, dir] of Object.entries(pkgDirs)) {
    mkdirSync(path.join(root, dir, 'src'), { recursive: true });
    writeFileSync(path.join(root, dir, 'package.json'), JSON.stringify({ name }));
    writeFileSync(path.join(root, dir, 'src/index.ts'), 'export {};\n');
  }
  for (const [file, code] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), code);
  }
  return root;
}
const messages = (root) => checkBoundaries(root).violations.map((v) => v.message);

afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

describe('findImports', () => {
  it('finds static, re-export, side-effect, multi-line, type and dynamic imports with lines', () => {
    const code = [
      "import a from 'a';",
      "import 'b';",
      "export * from 'c';",
      'import {',
      '  x,',
      "} from 'd';",
      "import type { T } from 'e';",
      "const f = await import('f');",
      "const g = require('g');",
    ].join('\n');
    expect(findImports(code)).toEqual([
      { spec: 'a', line: 1 },
      { spec: 'b', line: 2 },
      { spec: 'c', line: 3 },
      { spec: 'd', line: 4 },
      { spec: 'e', line: 7 },
      { spec: 'f', line: 8 },
      { spec: 'g', line: 9 },
    ]);
  });

  it('ignores import statements written inside string literals', () => {
    const code = `const a = "import 'x';";\nconst b = 'export * from "y";';\nconst c = \`require('z')\`;\n`;
    expect(findImports(code)).toEqual([]);
  });

  it('reads past regular expressions that contain quotes', () => {
    const code = "const re = /['\"`]/g;\nimport x from 'after-regex';\n";
    expect(findImports(code)).toEqual([{ spec: 'after-regex', line: 2 }]);
  });

  it('ignores imports inside comments and plain string constants', () => {
    const code = "// import a from 'a';\n/* import 'b'; */\nexport const s = 'c';\n";
    expect(findImports(code)).toEqual([]);
  });
});

describe('checkBoundaries', () => {
  it('passes a workspace that keeps every rule', () => {
    const root = workspace({
      'backend/server/src/main.ts':
        "import '@arena/auction';\nimport '@arena/rules';\nimport 'node:http';\n",
      'backend/modules/auction/src/index.ts':
        "import '@arena/rules';\nimport '@arena/league';\nimport 'fastify';\n",
      'frontend/web/src/main.ts': "import '@arena/ui';\nimport '@arena/rules';\nimport 'react';\n",
      'frontend/game-3d/src/index.ts': "import '@arena/cricket-physics';\nimport 'three';\n",
      'shared/contracts/src/index.ts': "import { z } from 'zod';\n",
      'shared/rules/src/index.ts': "import { x } from './money';\n",
      'shared/rules/src/money.ts': 'export const x = 1;\n',
      'shared/rules/test/money.test.ts':
        "import { it } from 'vitest';\nimport fc from 'fast-check';\n",
    });
    expect(checkBoundaries(root).violations).toEqual([]);
  });

  it('stops a pure package from importing another package, a library or a Node built-in', () => {
    const root = workspace({
      'shared/sim-engine/src/index.ts':
        "import '@arena/rules';\nimport 'lodash';\nimport 'node:fs';\n",
    });
    expect(messages(root)).toEqual([
      '@arena/sim-engine is pure and may not import other packages',
      '@arena/sim-engine is pure and may not import lodash',
      '@arena/sim-engine may not import Node built-ins (node:fs)',
    ]);
  });

  it('lets the tests of a pure package read files, but not its source', () => {
    const root = workspace({
      'shared/rules/test/real-players.ts': "import { readFileSync } from 'node:fs';\n",
      'shared/rules/src/index.ts': "import { readFileSync } from 'node:fs';\n",
    });
    expect(messages(root)).toEqual(['@arena/rules may not import Node built-ins (node:fs)']);
  });

  it('lets a tool use shared packages, Node and libraries, but not the frontend or backend', () => {
    const root = workspace({
      'tools/rules-lab/src/cli.ts':
        "import '@arena/rules';\nimport '@arena/sim-engine';\nimport 'node:fs';\nimport 'tsx';\nimport '@arena/web';\nimport '@arena/auction';\n",
    });
    expect(messages(root)).toEqual([
      'a tool may not import frontend or backend',
      'a tool may not import frontend or backend',
    ]);
  });

  it('lets nothing import a tool', () => {
    const root = workspace({
      'frontend/web/src/main.ts': "import '@arena/rules-lab';\n",
      'backend/server/src/main.ts': "import '@arena/rules-lab';\n",
    });
    expect(messages(root)).toEqual(['nothing may import a tool', 'nothing may import a tool']);
  });

  it('lets the build scripts of a package use Node and build tools, but not its source', () => {
    const root = workspace({
      'frontend/web/scripts/build.mjs':
        "import { readFileSync } from 'node:fs';\nimport * as esbuild from 'esbuild';\n",
      'frontend/web/src/main.ts': "import { readFileSync } from 'node:fs';\n",
    });
    expect(messages(root)).toEqual(['@arena/web may not import Node built-ins (node:fs)']);
  });

  it('still checks internal imports in build scripts', () => {
    const root = workspace({ 'frontend/web/scripts/build.mjs': "import '@arena/auction';\n" });
    expect(messages(root)).toEqual(['frontend may not import backend']);
  });

  it('forbids Math.random, Date.now and new Date() in pure source but not in its tests', () => {
    const root = workspace({
      'shared/rules/src/index.ts':
        'export const r = Math.random();\nexport const t = Date.now();\nexport const d = new Date();\n',
      'shared/rules/test/x.test.ts': 'const r = Math.random();\n',
    });
    const v = checkBoundaries(root).violations;
    expect(v.map((x) => [x.file, x.line])).toEqual([
      [path.join('shared/rules/src/index.ts'), 1],
      [path.join('shared/rules/src/index.ts'), 2],
      [path.join('shared/rules/src/index.ts'), 3],
    ]);
  });

  it('does not flag Math.random named in a comment or a string', () => {
    const root = workspace({
      'shared/rules/src/index.ts':
        "// never call Math.random here\nexport const note = 'no Math.random';\n",
    });
    expect(checkBoundaries(root).violations).toEqual([]);
  });

  it('stops the frontend importing the backend and the reverse', () => {
    const root = workspace({
      'frontend/web/src/main.ts': "import '@arena/auction';\n",
      'backend/modules/league/src/index.ts': "import '@arena/ui';\n",
    });
    expect(messages(root).sort()).toEqual([
      'backend may not import frontend',
      'frontend may not import backend',
    ]);
  });

  it('allows game-3d only its listed packages', () => {
    const root = workspace({ 'frontend/game-3d/src/index.ts': "import '@arena/rules';\n" });
    expect(messages(root)).toEqual([
      '@arena/game-3d may import only @arena/cricket-physics, @arena/contracts, @arena/sdk, @arena/ui',
    ]);
  });

  it('stops deep imports into another package and imports of unknown packages', () => {
    const root = workspace({
      'backend/modules/auction/src/index.ts':
        "import '@arena/league/src/internal';\nimport '@arena/nope';\n",
    });
    expect(messages(root)).toEqual([
      'deep import into @arena/league; import its public index only',
      'unknown internal package @arena/nope',
    ]);
  });

  it('stops backend modules using shared packages outside their list', () => {
    const root = workspace({
      'backend/modules/auction/src/index.ts': "import '@arena/cricket-physics';\n",
    });
    expect(messages(root)).toEqual([
      'a backend module may import only @arena/rules, @arena/sim-engine, @arena/contracts from shared',
    ]);
  });

  it('stops a relative import that leaves its package', () => {
    const root = workspace({
      'shared/rules/src/index.ts': "import '../../sim-engine/src/index';\n",
    });
    expect(messages(root)).toEqual([
      'relative import leaves its package; import the other package by name',
    ]);
  });

  it('lets @arena/contracts use zod and nothing else', () => {
    const root = workspace({
      'shared/contracts/src/index.ts': "import 'zod';\nimport 'lodash';\n",
    });
    expect(messages(root)).toEqual(['@arena/contracts may import only zod']);
  });
});

describe('cli', () => {
  const run = (root) => spawnSync(process.execPath, [cli, '--root', root], { encoding: 'utf8' });

  it('exits 1 and names the file and line of a deliberately illegal import', () => {
    const root = workspace({
      'shared/rules/src/index.ts': "export {};\nimport '@arena/sim-engine';\n",
    });
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(
      `${path.join('shared/rules/src/index.ts')}:2 import '@arena/sim-engine'`,
    );
  });

  it('exits 0 on a clean workspace', () => {
    expect(run(workspace({})).status).toBe(0);
  });

  it('passes on this repository', () => {
    const r = run(repoRoot);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
});
