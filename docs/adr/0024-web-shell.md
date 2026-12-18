# ADR 0024: Web shell

- Status: accepted
- Date: 18 December 2026
- Task: P1-11

## Owner decision (18 December 2026)

1. **Look: dark "auction night".** Deep navy surfaces, warm gold for bids and actions, and each franchise in its own colours from `teams.csv` (a short code on its colour, never a logo). Original app icon: a gold ring and gavel on navy.

## Choices the docs did not cover

2. **Packages** (README section 5):
   - `@arena/ui`: theme tokens for Tailwind 4 and small, accessible components (labelled fields, announced errors, badges that choose black or white text by contrast).
   - `@arena/sdk`: typed API calls checked against the contracts, sign-in calls, the live-room connection and the server clock.
   - `@arena/web`: the Vite app.
3. **Versions** (checked 18 December 2026, each at least 3 days old): React 19.3.1 with React Compiler 1.0 (through Babel 7.29, as the Vite React plugin documents), Vite 8.4.4, React Router 8.5.4 (the README said 7; 8 is current, README updated), TanStack Query 5.108.7, Tailwind 4.3.5, lucide-react 1.92.0, vite-plugin-pwa 2.0.0 and Playwright 1.66.0.
4. **The API moved under `/api`** (`/api/me`, `/api/leagues`…), next to Better Auth's `/api/auth`. Before, the app's page addresses (such as `/leagues/<id>`) would have collided with API routes. The WebSocket stays at `/ws`, and the API docs at `/docs`.
5. **New endpoints:**
   - public: `GET /api/config` (whether Google sign-in is on, and the terms version), `GET /api/franchises` (the ten teams and colours), and `GET /api/legal/terms|privacy` (the drafts, flagged as drafts);
   - members only: `GET /api/leagues/:id` (the lobby, with owner names, bots and the room code, never the password).
6. **One origin in development.** Vite (port 5173) forwards `/api`, `/ws` and `/docs` to the server on port 3000, in dev and preview, so cookies and sign-in just work. Better Auth trusts `WEB_ORIGIN`, which defaults to `http://localhost:5173` outside production. `pnpm dev` starts both.
7. **Origin checks always on.** Better Auth switches its cross-site check off by itself under a test runner. We set `disableOriginCheck: false`, so tests prove that a signed-in request from another site is refused (sign-out from `https://evil.example` gets 403).
8. **Screens:**
   - sign-in: email code, plus Google when configured;
   - finishing sign-up: name, the 18+ box and the current terms version, with the server deciding;
   - the legal pages, rendered from the drafts with a draft notice and no raw HTML;
   - My leagues: the list with a "Needs you" mark, creating a league with a franchise picker, and joining, which shows the free franchises when a choice is needed;
   - the lobby: the room code, owners and bots, the creator's tools with confirmations shown inline, and leaving;
   - the live room: status, the purse and squad board, the creator's "Start the auction", a live feed, "open in another tab" and "live elsewhere".

   The full auction console is P1-12.
9. **The live connection** RESUMEs after a drop. It fetches a new seat token, sends the last room event it saw, and ignores repeats. It stops for good when its seat moves to another tab or the account is live in another league. Pings feed a server clock, used only to draw countdowns.
10. **Installable (PWA).** A manifest with an original icon in three sizes (one maskable), and a service worker that caches the app shell but never the API or the live connection.
11. **Accessibility:** a skip link, visible gold focus rings, labelled controls, errors announced, live status announced, reduced motion honoured, and a franchise picker made of real radio buttons covering each choice (keyboard and touch).
12. **Browser tests.** Playwright drives Google Chrome on a desktop and a phone-sized screen. The development email sender can append sign-in codes to a file (`DEV_EMAIL_LOG`, development only) so tests read them like an inbox. Chrome cannot be downloaded in Claude's device shell, so the tests ran in Claude's cloud workspace against a packed copy of the project (no `.env`, no raw data, checked). That run used real PostgreSQL 18.7 and Valkey 9.2.2, with the server and the built app. CI does not run them yet; that needs Chrome in CI (P1-15).

## Result

The whole path passes in Chrome, on desktop and phone sizes:
- Two people sign up, and the server refuses until the 18+ box is ticked.
- One creates a league. The other joins with the room code and password, choosing from the free franchises (the creator's is not offered).
- Both enter the live room and see ₹120 Cr purses. The creator starts the auction, and both see the first player come up.
- A second tab takes the seat, and the first tab says so.
- The app is installable: the manifest and icons are served, and the service worker activates.
