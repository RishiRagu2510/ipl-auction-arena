// Module-boundary rules (README section 5, docs/adr/0001).
// Keep this file as data: the checker in check.mjs applies it.

/** Pure, deterministic packages: no imports at all outside the package, no I/O, no hidden randomness. */
export const PURE = ['@arena/rules', '@arena/sim-engine', '@arena/cricket-physics'];

/** The only third-party package that @arena/contracts may use. */
export const CONTRACTS_THIRD_PARTY = ['zod'];

/** Third-party packages any test file may use, on top of what its package may use. */
export const TEST_THIRD_PARTY = ['vitest', 'fast-check'];

/** What backend modules may import from shared/. */
export const MODULE_SHARED_ALLOWED = ['@arena/rules', '@arena/sim-engine', '@arena/contracts'];

/** game-3d is a lazy chunk and imports only these internal packages. */
export const GAME_3D_ALLOWED = [
  '@arena/cricket-physics',
  '@arena/contracts',
  '@arena/sdk',
  '@arena/ui',
];

/** Code patterns that break determinism; forbidden in the source of pure packages. */
export const PURE_FORBIDDEN_CODE = [
  {
    pattern: /\bMath\.random\b/,
    message: 'Math.random is forbidden in a pure package; take a seed',
  },
  {
    pattern: /\bDate\.now\b/,
    message: 'Date.now is forbidden in a pure package; pass the time in',
  },
  {
    pattern: /\bnew\s+Date\s*\(/,
    message: 'new Date() is forbidden in a pure package; pass the time in',
  },
  { pattern: /\bperformance\.now\b/, message: 'performance.now is forbidden in a pure package' },
  {
    pattern: /\bcrypto\.getRandomValues\b/,
    message: 'crypto randomness is forbidden in a pure package; take a seed',
  },
];
