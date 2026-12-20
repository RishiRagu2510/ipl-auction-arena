# 0062: Testing with friends through a free Cloudflare Quick Tunnel (pnpm share)

Date: 20 December 2026. Status: accepted (owner).

## Context

The owner wants to test with friends for free before deciding on hosting. Free hosts in December
2026 were checked:
- Render's free web service spins down after 15 minutes without traffic, which stops auctions and
  matchdays, and its free PostgreSQL expires after 30 days.
- Fly.io's new free plan (November 2026) is $5 of usage a month, then pay-as-you-go.
- Oracle's Always Free Arm server (2 cores and 12 GB since June 2026) works, but takes an hour to
  set up.

The owner chose to start on his own Mac with a Cloudflare Quick Tunnel, which needs no account,
and to sign friends in by email code through Gmail SMTP with an app password.

## Decision

`pnpm share` (tools/share) does the following:
- checks `.env`: SMTP is required, and the fast development settings are refused;
- starts PostgreSQL and Valkey, migrates the database and builds the web app;
- runs `cloudflared tunnel --url http://localhost:5173` and reads the link from its output;
- starts the server in production mode at that link:
  - `AUTH_URL` and `WEB_ORIGIN` are the link, and `TRUST_PROXY` is on;
  - the real timers are used;
  - Google sign-in stays on when it is set up in `.env`; the command prints the link's redirect
    address, which the owner adds in Google Cloud Console on each start (owner decision, 20 Dec
    2026, after first switching Google off). Email codes work meanwhile;
- starts `vite preview` behind the link (`ARENA_SHARE_HOST`, the one host it allows), which
  proxies `/api` and `/ws` to the server;
- prints the link, keeps the Mac awake (`caffeinate`), and stops everything on Ctrl-C, SIGTERM or
  when the Terminal window closes. Logs go to `.share/`, which git ignores.

## Verified

Cloudflare itself cannot be reached from the build workspace. A stand-in played its part: it
printed the same banner and served HTTPS for the printed host in front of the web app, and a local
mail catcher stood in for Gmail. The following were checked:
- the refusal of a wrong `.env`;
- the full start;
- two browsers signing in with codes received by email through SMTP;
- a league created and joined;
- both players live in the room, with a bid going through the WebSocket at the real timer;
- a secure session cookie;
- a real Ctrl-C in a terminal stopping every part.

## Limits

The owner's Mac must stay on. The link changes on every start. Cloudflare offers no uptime
guarantee and calls Quick Tunnels a testing tool. Real hosting is decided after this test.
