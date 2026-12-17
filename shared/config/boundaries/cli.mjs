#!/usr/bin/env node
// Usage: node shared/config/boundaries/cli.mjs [--root <dir>]
// Exits with 1 when any package breaks a module boundary.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBoundaries } from './check.mjs';

const args = process.argv.slice(2);
const rootFlag = args.indexOf('--root');
const root =
  rootFlag >= 0 && args[rootFlag + 1]
    ? path.resolve(args[rootFlag + 1])
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const { packages, files, violations } = checkBoundaries(root);
if (violations.length > 0) {
  console.error(`Boundary check FAILED: ${violations.length} violation(s)`);
  for (const v of violations) {
    const what = v.spec ? ` import '${v.spec}'` : '';
    console.error(`  ${v.file}:${v.line}${what}: ${v.message}`);
  }
  process.exit(1);
}
console.log(`Boundary check passed: ${packages.length} packages, ${files} source files.`);
