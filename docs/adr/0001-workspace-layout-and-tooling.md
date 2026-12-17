# ADR 0001: Workspace layout, tooling versions and the boundary check

- Status: accepted
- Date: 17 December 2026
- Task: P0-01

## Context

The README planned `apps/`, `modules/` and `packages/`. The owner chose a layout by who uses the code, and asked that tool versions be checked before pinning.

## Decisions

1. **Layout (owner decision).** `backend/` (server only: `backend/server`, `backend/modules/*`), `frontend/` (browser only), `shared/` (pure packages and contracts used by both, plus `shared/config` for tooling) and `data/` (Python, outside pnpm). One pnpm workspace at the top. Packages are named `@arena/<folder>`. README section 5 is updated to match.
2. **Pinned versions** (latest stable on 17 December 2026, held to pnpm's minimum release age):

   | Tool | Version | Note |
   |---|---|---|
   | pnpm | 12.29.0 | `packageManager` in `package.json` |
   | Node.js | 26 (LTS, 26.15.0 today) in CI via `.nvmrc`; `engines` allows 22.12 and later | The Linux shell Claude uses on the owner's Mac cannot download Node 26 (nodejs.org is blocked there) and runs Node 22.24. Every pinned tool supports both. |
   | TypeScript | 7.0.2 | Native compiler; no problem found with the current setup |
   | Turborepo | 2.11.14 | 2.11.17 was released today and held back by pnpm's release-age check |
   | Biome | 2.6.11 | Lints and formats code and JSON; Markdown and `data/` (owned by the Python project, with generated files) are excluded |
   | Vitest | 5.1.2 | |
   | fast-check | 4.11.0 | 5.0 (a new major) and 4.11.1 were both released today; revisit when P0-02 needs property tests |
   | @types/node | 26.6.12 | |
   | GitHub Actions | checkout v7, setup-node v7, pnpm/action-setup v6 | |

   pnpm's minimum-release-age safeguard is kept on. We pin versions old enough to pass it rather than adding exceptions.
3. **TypeScript settings.** `shared/config/tsconfig.base.json`: strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, bundler resolution, no emit (packages export their `src/index.ts`). `tsconfig.pure.json` gives pure packages only the ES2024 library, with no DOM and no Node types, so I/O cannot even type-check there.
4. **Boundary check.** `pnpm check:boundaries` runs `shared/config/boundaries/cli.mjs` (plain JavaScript, no build step). The rules are data in `rules.mjs` and follow README section 5. It reads every source file of every workspace package, blanks out comments and the contents of strings, templates and regular expressions, and checks each import:
   - pure packages (`rules`, `sim-engine`, `cricket-physics`) import nothing outside themselves; their tests may also use `vitest` and `fast-check`;
   - `contracts` may use only `zod`;
   - `frontend` and `backend` never import each other; backend modules may use only `rules`, `sim-engine` and `contracts` from `shared`; `game-3d` only `cricket-physics`, `contracts`, `sdk` and `ui`;
   - no deep imports into another package, no relative import that leaves its package, no unknown `@arena/*` package;
   - Node built-ins only in `backend` and `shared/config`.
5. **Determinism guard (addition).** The same check refuses `Math.random`, `Date.now`, `new Date(`, `performance.now` and `crypto.getRandomValues` in the source of pure packages (CLAUDE.md rule 5), so a slip fails CI instead of being found in review. Tests are exempt.

## Consequences

- The check is pattern-based, not a full parser. It handles comments, strings, template literals and regular expressions, and has tests for each. An exotic construct could still confuse it; if one does, it fails loudly rather than silently.
- `node_modules` installed by Claude's Linux shell holds Linux builds of Biome and Turborepo. On the Mac, run `pnpm install` once before using the tools there.
