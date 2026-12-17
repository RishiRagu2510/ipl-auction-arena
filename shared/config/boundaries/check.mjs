// Module-boundary check. Walks every workspace package, finds its imports and checks them
// against rules.mjs. Exported for tests; cli.mjs runs it on the repository.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import {
  CONTRACTS_THIRD_PARTY,
  GAME_3D_ALLOWED,
  MODULE_SHARED_ALLOWED,
  PURE,
  PURE_FORBIDDEN_CODE,
  TEST_THIRD_PARTY,
} from './rules.mjs';

const SOURCE_EXT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const SKIP_DIRS = new Set(['node_modules', 'dist', '.turbo', 'coverage']);
const BUILTINS = new Set(builtinModules);

/**
 * @typedef {'shared' | 'frontend' | 'backend-module' | 'backend-server' | 'tools'} Zone
 * @typedef {{ name: string, dir: string, zone: Zone }} Pkg
 * @typedef {{ file: string, line: number, spec: string, message: string }} Violation
 */

/** Finds workspace packages in the folders named in pnpm-workspace.yaml. @returns {Pkg[]} */
export function findPackages(root) {
  /** @type {Array<[string, Zone, boolean]>} folder, zone, whether the folder holds packages */
  const places = [
    ['shared', 'shared', true],
    ['frontend', 'frontend', true],
    ['backend/modules', 'backend-module', true],
    ['backend/server', 'backend-server', false],
    ['tools', 'tools', true],
  ];
  /** @type {Pkg[]} */
  const pkgs = [];
  for (const [rel, zone, isParent] of places) {
    const base = path.join(root, rel);
    if (!existsSync(base)) continue;
    const dirs = isParent
      ? readdirSync(base)
          .map((d) => path.join(base, d))
          .filter((d) => statSync(d).isDirectory())
      : [base];
    for (const dir of dirs) {
      const manifest = path.join(dir, 'package.json');
      if (!existsSync(manifest)) continue;
      const { name } = JSON.parse(readFileSync(manifest, 'utf8'));
      pkgs.push({ name, dir, zone });
    }
  }
  return pkgs;
}

/** @returns {string[]} */
function sourceFiles(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (SOURCE_EXT.has(path.extname(entry.name)) && !entry.name.endsWith('.d.ts'))
      out.push(full);
  }
  return out;
}

const REGEX_CAN_FOLLOW = new Set([
  '',
  '(',
  ',',
  '=',
  ':',
  '[',
  '!',
  '&',
  '|',
  '?',
  '{',
  '}',
  ';',
  '+',
  '-',
  '*',
  '%',
  '<',
  '>',
  '~',
  '^',
]);

/**
 * Returns the code with comments, and the contents of strings, template literals and regular
 * expressions, replaced by spaces. Quotes and every character position (and so every line number)
 * are kept, so a match in the result can be read back from the original code.
 */
export function maskCode(code) {
  const out = code.split('');
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  let i = 0;
  let prev = ''; // last significant character outside comments and literals
  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      const end = code.indexOf('\n', i);
      const stop = end === -1 ? code.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end === -1 ? code.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < code.length && code[j] !== c) {
        if (code[j] === '\\') j++;
        else if (c !== '`' && code[j] === '\n') break;
        j++;
      }
      blank(i + 1, j);
      i = j + 1;
      prev = c;
    } else if (
      c === '/' &&
      (REGEX_CAN_FOLLOW.has(prev) ||
        /\b(return|typeof|case|do|else|in|of)$/.test(code.slice(Math.max(0, i - 7), i).trimEnd()))
    ) {
      let j = i + 1;
      let inClass = false;
      while (j < code.length && code[j] !== '\n') {
        if (code[j] === '\\') j++;
        else if (code[j] === '[') inClass = true;
        else if (code[j] === ']') inClass = false;
        else if (code[j] === '/' && !inClass) break;
        j++;
      }
      blank(i + 1, j);
      i = j + 1;
      prev = '/';
    } else {
      if (!/\s/.test(c)) prev = c;
      i++;
    }
  }
  return out.join('');
}

const IMPORT_RE =
  /(?:^|[^.\w$])(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\s+from\s+)?['"]|(?:^|[^.\w$])(?:import|require)\s*\(\s*['"]/g;

/** Lists the module specifiers a file imports, with line numbers. */
export function findImports(code) {
  const masked = maskCode(code);
  /** @type {Array<{ spec: string, line: number }>} */
  const found = [];
  for (const m of masked.matchAll(IMPORT_RE)) {
    const quoteAt = m.index + m[0].length - 1;
    const quote = code[quoteAt];
    const close = code.indexOf(quote, quoteAt + 1);
    if (close === -1) continue;
    const spec = code.slice(quoteAt + 1, close);
    const keywordAt = m.index + (/^[^a-z]/.test(m[0]) ? 1 : 0);
    const line = code.slice(0, keywordAt).split('\n').length;
    found.push({ spec, line });
  }
  return found;
}

const isTestFile = (pkgDir, file) => {
  const rel = path.relative(pkgDir, file).split(path.sep);
  return rel[0] === 'test' || rel[0] === 'tests' || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);
};

/** Build tooling: files in a package's top-level scripts/ folder (docs/adr/0009). */
const isToolingFile = (pkgDir, file) =>
  path.relative(pkgDir, file).split(path.sep)[0] === 'scripts';

const packageNameOf = (spec) => {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
};

/** Can package `from` import internal package `to`? Returns a reason when it cannot. */
export function internalRule(from, to) {
  if (from.name === to.name) return null;
  if (to.zone === 'tools' && from.zone !== 'tools') return 'nothing may import a tool';
  if (from.zone === 'tools') {
    // Developer tools (docs/adr/0012): shared packages only, never the game's frontend or backend.
    return to.zone === 'shared' || to.zone === 'tools'
      ? null
      : 'a tool may not import frontend or backend';
  }
  if (PURE.includes(from.name)) return `${from.name} is pure and may not import other packages`;
  if (from.name === '@arena/contracts') return '@arena/contracts may import only zod';
  if (from.name === '@arena/config')
    return '@arena/config is tooling and may not import other packages';
  if (from.zone === 'frontend') {
    if (to.zone === 'backend-module' || to.zone === 'backend-server')
      return 'frontend may not import backend';
    if (from.name === '@arena/game-3d' && !GAME_3D_ALLOWED.includes(to.name))
      return `@arena/game-3d may import only ${GAME_3D_ALLOWED.join(', ')}`;
    return null;
  }
  if (from.zone === 'backend-module') {
    if (to.zone === 'frontend') return 'backend may not import frontend';
    if (to.zone === 'backend-server') return 'a backend module may not import the server app';
    if (to.zone === 'shared' && !MODULE_SHARED_ALLOWED.includes(to.name))
      return `a backend module may import only ${MODULE_SHARED_ALLOWED.join(', ')} from shared`;
    return null;
  }
  if (from.zone === 'backend-server') {
    if (to.zone === 'frontend') return 'backend may not import frontend';
    return null;
  }
  return null;
}

/** Checks one import. Returns a reason when it breaks a rule. */
function checkSpec(pkg, file, spec, byName) {
  const test = isTestFile(pkg.dir, file);
  if (spec.startsWith('.') || spec.startsWith('/')) {
    const target = path.resolve(path.dirname(file), spec);
    const rel = path.relative(pkg.dir, target);
    if (rel.startsWith('..') || path.isAbsolute(rel))
      return 'relative import leaves its package; import the other package by name';
    return null;
  }
  const bare = spec.startsWith('node:') ? spec.slice(5) : spec;
  if (spec.startsWith('node:') || BUILTINS.has(bare.split('/')[0])) {
    if (test) return null; // tests may read real data files (docs/adr/0004)
    if (isToolingFile(pkg.dir, file)) return null; // build scripts run in Node (docs/adr/0009)
    if (
      pkg.zone === 'backend-module' ||
      pkg.zone === 'backend-server' ||
      pkg.zone === 'tools' ||
      pkg.name === '@arena/config'
    )
      return null;
    return `${pkg.name} may not import Node built-ins (${spec})`;
  }
  const name = packageNameOf(spec);
  if (name.startsWith('@arena/')) {
    const target = byName.get(name);
    if (!target) return `unknown internal package ${name}`;
    if (spec !== name && target.name !== pkg.name)
      return `deep import into ${name}; import its public index only`;
    return internalRule(pkg, target);
  }
  // third-party package
  if (test && TEST_THIRD_PARTY.includes(name)) return null;
  if (isToolingFile(pkg.dir, file) && !PURE.includes(pkg.name)) return null;
  if (PURE.includes(pkg.name)) return `${pkg.name} is pure and may not import ${name}`;
  if (pkg.name === '@arena/contracts' && !CONTRACTS_THIRD_PARTY.includes(name))
    return `@arena/contracts may import only ${CONTRACTS_THIRD_PARTY.join(', ')}`;
  return null;
}

/** Runs every check on the workspace at `root`. @returns {{ packages: Pkg[], files: number, violations: Violation[] }} */
export function checkBoundaries(root) {
  const packages = findPackages(root);
  const byName = new Map(packages.map((p) => [p.name, p]));
  /** @type {Violation[]} */
  const violations = [];
  let files = 0;
  for (const pkg of packages) {
    for (const file of sourceFiles(pkg.dir)) {
      files++;
      const code = readFileSync(file, 'utf8');
      const relFile = path.relative(root, file);
      for (const { spec, line } of findImports(code)) {
        const message = checkSpec(pkg, file, spec, byName);
        if (message) violations.push({ file: relFile, line, spec, message });
      }
      if (PURE.includes(pkg.name) && !isTestFile(pkg.dir, file)) {
        const lines = maskCode(code).split('\n');
        lines.forEach((text, i) => {
          for (const { pattern, message } of PURE_FORBIDDEN_CODE)
            if (pattern.test(text))
              violations.push({ file: relFile, line: i + 1, spec: '', message });
        });
      }
    }
  }
  return { packages, files, violations };
}
