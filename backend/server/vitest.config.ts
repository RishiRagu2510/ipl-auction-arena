// The server's tests read the repo-root .env first (like the server), so on the owner's Mac they
// use the game's own PostgreSQL and Valkey from Docker Compose. Variables already set win (CI).
import { defineConfig } from 'vitest/config';

// Integration tests: some play whole seasons to their Finals ("Simulate the rest", P4-07), so a
// test may take longer than vitest's default 5 seconds.
export default defineConfig({
  test: { setupFiles: ['./test/support/env.ts'], testTimeout: 30_000 },
});
