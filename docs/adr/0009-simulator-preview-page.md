# ADR 0009: Simulator preview page (developer tool)

- Status: accepted
- Date: 17 December 2026
- Owner request: check the simulator in Chrome before the role values are set

## Decisions

1. **`frontend/sim-lab` (`@arena/sim-lab`)** is a developer tool, not part of the game. It runs the real `@arena/sim-engine` in the browser. You pick two real franchises, an XI draw seed and a match seed, and see the full scorecard and ball-by-ball, plus averages over 100 to 5,000 matches beside the real 2023–2026 figures.
2. **One file, no install (owner choice).** `pnpm --filter @arena/sim-lab build` writes `frontend/sim-lab/dist/sim-lab.html`, about 40 KB, with the code, styles and data inside. It is opened by double-clicking and makes no network requests. The built file is git-ignored and rebuilt at any time.
3. **XIs until there is an auction.** Each XI is drawn from the 2027 auction pool by a seeded shuffle: 4 batters, a keeper, 2 all-rounders, 2 pace and 2 spin, at most 4 overseas, the two XIs never sharing a player. Every player is rated 50 until the role values are approved. Fielders are not modelled, so catches read "c (fielder)".
4. **Real league averages are shown only on this page**, labelled as developer calibration. The game itself still shows no real IPL statistics (CLAUDE.md rule 7). Remove the comparison if the owner prefers.
5. **Boundary-check exception for build scripts.** Files in a package's top-level `scripts/` folder are build tooling. They may use Node built-ins and build tools such as esbuild. Their internal imports are still checked, and package source is unchanged. Two tests cover this.
6. **Tools.** esbuild 0.28.2, released August 2026. Its install script is not run (pnpm's default), and it is not needed.
