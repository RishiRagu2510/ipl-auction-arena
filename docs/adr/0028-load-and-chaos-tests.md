# ADR 0028: Load and chaos tests

- Status: accepted
- Date: 18 December 2026
- Task: P1-15

## Owner decisions (18 December 2026)

1. **"1,000 simultaneous bidders" means 100 leagues of 10 people**, every franchise a live test account, all bidding on one server.
2. **Bid reply targets:** p95 under 150 ms and p99 under 300 ms, measured from sending a bid to its `bid.placed` (accepted) or `bid.rejected` coming back. There must also be no lost or doubled bids and exactly one winner per lot.
3. **The tests run in the build workspace**, with the scripts committed so they can be rerun anywhere.
4. **A Node load runner instead of k6.** The official k6 could not be downloaded in the workspace (GitHub and dl.k6.io are blocked there). The only copy reachable was an anonymous PyPI repackaging, which was not used. The runner (`tools/load`, `pnpm load`) uses the same `ws` library as the server tests. k6 can be added in Phase 5.
5. **Reserve list:** later. P1-09 stays open until the owner supplies the file.

## How it works

- `pnpm load <double-bid|bidders|storm|failover|all>` migrates and seeds the TEST database. It then starts the server as separate processes (one HTTP, two WebSocket, one or two workers, `LOG_LEVEL=warn`, real timers: 10-second bid timer, 3-second gap), signs up throwaway `example.test` accounts with emailed codes read from a development email log, creates the leagues, and runs the scenario.
- It prints a JSON report (also written to `.load/`, which git ignores) and exits 1 if any check fails.
- **Every scenario checks:**
  - each connection saw every room event exactly once, in order (a per-connection sequence check; direct replies such as `bid.rejected` and `pong` are not room events);
  - no unexpected `error` events;
  - every `bid.placed` any member saw is in `auction.bids`, waiting for the background ledger writer;
  - every sale the room announced has the same single winner in `auction.lots`.
- **Bidders behave like people.** On each new lot a member joins in with a 60% chance and a private limit of one to four times the base price. On each price change it bids after 100 ms to 1.5 s, only amounts the rules allow (`nextBid`, `maxBid`, squad and overseas limits).

## Scenarios and the first results (18 December 2026, build workspace: 2 CPU cores, 8 GB; runner, server, PostgreSQL 18 and Valkey 9 on the same machine)

| Scenario | What it does | Result |
|---|---|---|
| double-bid | 50 leagues with 3 live members. At each price the two members not leading bid the same amount on the same price, the second 0 to 20 ms after the first; 10,000 pairs | **Pass.** 10,000 pairs, exactly one winner in each (the other: `STALE_BID`), all 10,000 stored; replies p95 6 ms, p99 9 ms |
| bidders | 1,000 members in 100 auctions bidding for 2 minutes | **Pass.** 10,879 bids accepted and stored, 512 sales checked; replies p50 1 ms, p95 2 ms, p99 3 ms, max 20 ms; no gaps or repeats |
| storm | 1,000 members drop at the same moment and reconnect at once with RESUME | **Pass.** All 1,000 back (p50 2.4 s, p95 3.1 s, max 3.2 s, with the 1,000 clients on the same 2 cores); no missed or repeated events; bidding carried on; 5,345 bids stored |
| failover | 300 members in 30 auctions, two WebSocket servers and two workers. One WebSocket server killed (SIGKILL) at 18 s, one worker at 38 s | **Pass.** The 150 members on the killed server were back on the other within 0.7 s with no missed or repeated events; all 1,937 announced bids stored; auctions kept selling (22 sold before the kills, 87 by the end) |

## Limits of these numbers

- Everything ran on one small machine over loopback, so the times leave out network delay. They show the server's own work is far inside the targets. Real latency will be checked again on the hosting stage (Phase 5).
- Reconnect time in the storm is dominated by 1,000 seat requests and WebSocket handshakes from one runner process on the same 2 cores. No target was set for it; it is reported.
- The engine-level tests from P1-07 (10,000 pairs, worker killed while holding ledger entries) still run in `pnpm test`. These runs add the network, the gateway and real processes.
