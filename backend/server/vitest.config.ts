// The server's tests read the repo-root .env first (like the server), so on the owner's Mac they
// use the game's own PostgreSQL and Valkey from Docker Compose. Variables already set win (CI).
import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { setupFiles: ['./test/support/env.ts'] } });
