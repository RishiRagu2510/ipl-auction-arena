# ADR 0055: Full load tests and failover drills

- Status: accepted (workspace results; a rerun on a hosted stage is still to come)
- Date: 20 December 2026
- Task: P7-01

## Owner decisions (20 December 2026)

1. **Where:** in the build workspace now, as real processes (as in P1-15). Rerun on a server once one exists, to add real network latency.
2. **Scale:** aim for the README's Stage 2 (5,000+ concurrent users, about 500 rooms), step up, and report where it holds.
3. **Coverage beyond the auction:** matchdays under load; Valkey and PostgreSQL restarts; process kills during matchdays.

## Machine

The build workspace: 2 CPU cores and 8 GB. The runner, every simulated user, one HTTP process, two WebSocket processes, one or two workers, PostgreSQL 18 and Valkey 9 all share those 2 cores, over loopback. Times leave out network delay.

## New scenarios (`pnpm load <name>`; `tools/load`)

- **`scale`:** leagues of 10 live bidders are added in steps (1,000, 2,000, 3,500 and 5,000 members), every auction kept running. Each step is measured for a minute: bid replies, each server process's CPU, and the runner's own event-loop delay.
- **`matchdays`:** many leagues play a whole season at once. Each has two signed-in owners and eight bots, with squads of real players from `players.csv`.
  - The owners behave like the web page: they refetch on the same room events, submit a lineup and press ready after a person's pause, chat, and read the table and history.
  - Steps are 15 s for lineups and 10 s for ready (development timers), so a season takes minutes.
  - Checked: every season archived with 24 matches, its stats and its archive file; every room event exactly once; no server error; API reply times.
- **Drills** (`valkey-restart`, `valkey-crash`, `postgres-restart`, `matchday-failover`): 30 live auctions and 30 matchday leagues run together, and the failure happens 40 s in:
  - Valkey stopped cleanly, or killed with SIGKILL, and started again 3 s later on its append-only file (`appendfsync everysec`, as in `infra/compose`);
  - PostgreSQL restarted (`PG_RESTART_CMD`);
  - a WebSocket server killed, then a worker.
  
  Checked: every room event exactly once; every announced bid stored; auctions sell again; every season finishes; no server process dies by itself; no server error outside the failure itself.

## Results

| Scenario | Result |
|---|---|
| scale: 1,000 members, 100 auctions | **Pass.** Bid replies p95 10 ms, p99 19 ms |
| scale: 2,000 members, 200 auctions | **Pass.** p95 52 ms, p99 103 ms |
| scale: 3,500 members, 350 auctions | **Pass.** p95 79 ms, p99 126 ms |
| scale: **5,000 members, 500 auctions** | **Pass.** p95 **97 ms**, p99 **149 ms** (targets 150 and 300). All 64,229 announced bids stored, 42,304 sales checked, no event missed or repeated. WebSocket processes about 27% of a core each, the worker 16%. The runner itself was the strained part (event-loop delay p99 150 ms) |
| matchdays: 100 leagues (200 owners) | Every season archived with 24 matches, stats and file; no event missed or repeated; no server error. **API replies p50 400 ms, p95 1.3 s** (bar of 300 ms not met) |
| matchdays: **500 leagues** (1,000 owners, 12,000 matches) | Same correctness, all 500 seasons archived. **API replies p50 1.6 s, p95 4.5 s** |
| matchday-failover (ws killed, then a worker) | **Pass.** 5,490 of 5,490 bids stored; members back with every event once; every season archived |
| valkey-restart (clean, 3 s down) | **Pass** after the fix below. 3,416 of 3,416 bids stored; auctions sold again; no failed request |
| valkey-crash (SIGKILL, 3 s down) | **Pass** after the fix below. 3,340 of 3,340 bids stored; nothing lost with fsync every second at this write rate |
| postgres-restart | **Pass** after the fix below. 4,194 of 4,194 bids stored; no process died; no failed request |

## Bugs found and fixed

1. **A PostgreSQL restart stopped every server process.** PostgreSQL ends pooled connections. The pool reported an idle one as an `error` event, and with no listener Node stops the process. Fixed in `db/client.ts`:
   - the pool now logs the loss (message only: the error object holds the connection settings, password included) and reconnects on the next query;
   - a transaction whose connection is lost now throws that error rather than a misleading one from the rollback, and the broken connection is not given back to the pool.
   
   Test: `test/db-resilience.test.ts`, which ends the connections with `pg_terminate_backend`, idle and inside a transaction.
2. **While Valkey was down, lineups and ready presses answered 500 even though the change was saved.** The Valkey client fails commands at once while disconnected; that stays, so a bid fails fast. Room announcements after a committed matchday change (`announce` in `services/matches.ts`) are now retried for about 6 s. After that they are given up with a log line, and the request still succeeds. A failed event never got a seq, so nobody sees a gap, and none is sent twice. Test: `test/announce.test.ts`.
3. **Load runner:**
   - a bid fired while a socket was reconnecting crashed the runner, leaving server processes holding the ports; the runner now skips sends on a closed socket and kills its processes if it exits;
   - `Math.max(...values)` overflowed the stack on about 150,000 measurements;
   - sign-in codes are read incrementally, so 5,000 sign-ups take about 5 minutes.

## Finding for the owner: matchday API replies under a burst

When a matchday is played, every owner's page refetches at the same moment. That is realistic when leagues share a scheduled session time. Each matches view costs about 20 database round trips: it loads every franchise's squad to show one. Table and history requests add more. With PostgreSQL sharing 2 cores with everything else, a burst of 200 to 1,000 owners queues for seconds. The HTTP process itself stays responsive (`/healthz` p95 14–23 ms). No server error occurs and no result is wrong; replies are just slow. The README sets no API reply target. Proposed: make the matches view much cheaper (one franchise's squad, fewer and parallel queries), set a target, and measure again.

## Owner decision and follow-up (20 December 2026): the matchday API made cheaper

The owner chose to optimise at once, with a target of **p95 under 500 ms at 100 leagues on this machine** (the matchdays check now uses it). Measured first: a matches view ran 19 SQL statements (3 of them the sign-in check), and it loaded all ten franchises' contracts, players and ratings to show one squad. Changes:

- A small per-process cache (`services/memo.ts`: a time limit, shared in-flight loads, a size bound, failures not kept):
  - a season's tournament id is cached (it never changes);
  - role values are cached (fixed per version);
  - the league's squads are cached for the **matches view only**, for at most 60 s while the matches run (contracts change only at retentions and auctions; ratings are frozen per season).
  
  The simulation always reads squads afresh. Every per-matchday fact (step, lineups, ready, results, live matches) is still read fresh on every request.
- The matches view and the table now run their independent reads together, in a few waves, instead of one after another.

| | Before | After |
|---|---|---|
| Statements per matches view | 19 | 14 (less data each) |
| 100 leagues: API p50 / p95 / p99 | 400 / 1,290 / 3,133 ms | **19 / 206 / 315 ms** (target met) |
| 500 leagues: API p50 / p95 / p99 | 1,569 / 4,463 / 5,626 ms | 405 / 1,914 / 2,948 ms (reported; no target at this size on 2 shared cores) |

At 500 leagues the table is now the slowest request (p50 964 ms): it aggregates the caps race from every player line on each request. That is the next step if a hosted rerun shows it is needed.

## Still to do

- Rerun everything on a hosted stage (real network latency, PostgreSQL on its own machine), and drill a managed database's standby failover there.
