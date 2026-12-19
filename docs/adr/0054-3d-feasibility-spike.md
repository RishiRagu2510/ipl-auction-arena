# ADR 0054: The 3D feasibility test (spike)

- Status: built; the go decision waits for the owner's phone report
- Date: 19 December 2026
- Task: P6-01

## Owner decisions (19 December 2026)

1. **Assets:** CC0 models from GitHub. The character is Quaternius's RobotExpressive (CC0 1.0) from the three.js repository, used for both bowler and batter with different tints. The stadium, pitch, stumps and ball are built in code. Recorded in `assets/LICENSES.md` with the file's SHA-256.
2. **First-load budget:** at most **5 MB** gzipped for everything a first visit to the 3D page downloads (page, entry code and styles, the 3D chunk, the models).
3. **Phone test:** the owner runs the frame-rate check on his own mid-range Android phone and reports the numbers and the model.

## What was built

- **`@arena/cricket-physics`** (shared, pure):
  - the README's `judgeShot`, with the planning values (40 / 100 / 150 / 150 ms);
  - the bowler's pick (line, length, pace, movement) and its limits;
  - flight time and a 60-point ball path, using only + − × ÷ so every browser gets the same numbers;
  - a seeded ball outcome (a placeholder, not calibrated);
  - the client's clock-offset estimate from the quickest of several pings.
- **Server room** (`/ws/spike`, only with `DEV_SPIKE=1`, refused in production; signed-in users only), sketched as a flow:
  - the bowler picks within 10 s, else the AI picks;
  - the release is scheduled 600 ms ahead and sent to both players with the path;
  - the batter's first press is judged on arrival;
  - the result goes to both;
  - artificial lag and jitter (`?lag=&jitter=`) are applied in the server, both ways and in order.
  
  A dropped batter means the ball is left alone; a dropped bowler is covered by the AI; a player who rejoins keeps the score. The protocol is throwaway (`SpikeClientMessage` / `SpikeServerMessage` in contracts).
- **`@arena/game-3d`** (frontend, lazy route `/spike`):
  - a React Three Fiber scene: stadium, pitch, two animated robots, the ball on the server's path and clock;
  - a pitch map for the bowler;
  - for the batter: shot buttons, a 360° aiming cone, and a timing meter driven by `requestAnimationFrame` and CSS transforms;
  - a frame-rate report for one over.
  
  Per-frame work never goes through React state. Its JavaScript chunk is named `game-3d-*` and kept out of the app shell's precache, so other pages never download three.js.
- **Demo over:** played in the browser with the same maths and no server or sign-in, so the frame rate can be measured on a phone over Wi-Fi.

## Results

**Fairness** (server test `spike.test.ts`): 20 simulated honest players × 25 deliveries per round trip. Each had human timing error (normal, SD 30 ms), the same error sequence at every round trip, a clock skewed by up to ±3 s, and 10 ms jitter.

| Round trip | PERFECT | GOOD | MISSED |
|---|---|---|---|
| 20 ms | 81.8% | 18.2% | 0% |
| 30 ms | 82.2% | 17.8% | 0% |
| 80 ms | 82.6% | 17.4% | 0% |
| 150 ms | 82.2% | 16.6% | 1.2% |
| 220 ms | 77.6% | 8.8% | 13.6% |
| 300 ms | 38.0% | 5.4% | 56.6% |

**Go condition met:** at 150 ms PERFECT is within 0.0–0.2 points of 30 ms (limit 2).

**Forced disconnect** (server test and browser test, at 150 ms): the ball in flight is left alone, the batter rejoins with the same score, and the AI bowls when the bowler is gone.

**Download:** 0.60 MB gzipped. The 3D chunk is 263 KB, the app entry 199 KB, the robot 136 KB, styles 6 KB. Well within 5 MB. CI now builds the web app and runs this check (`pnpm --filter @arena/web budget:3d`).

**Frame rate:** waiting for the owner's phone report. My workspace has no GPU: software rendering gave 12 fps, which says nothing about phones.

## A finding to decide before the match center

The README says an honest player is judged the same from 0 to 280 ms round trip. With the planning values that only holds up to about 160 ms. A press counts only if its message *arrives* within 150 ms of contact, so at long round trips late-side presses are dropped as MISSED (13.6% at 220 ms, 56.6% at 300 ms). The fix is to drop a press only when even its earliest trusted time (arrival minus the 150 ms cap) is past the GOOD window, i.e. a grace of 100 + 150 = 250 ms. That is proposed to the owner as a README change. The spike keeps the README's values.

## Owner decision (20 December 2026): late grace 250 ms

The finding above was accepted: the late grace is now the GOOD window plus the compensation cap, **250 ms** (`SPIKE_TIMING.lateGraceMs`; README updated). Rerun of the fairness test:

| Round trip | PERFECT | GOOD | MISSED |
|---|---|---|---|
| 20 ms | 82.6% | 17.4% | 0% |
| 30 ms | 82.4% | 17.6% | 0% |
| 80 ms | 82.4% | 17.6% | 0% |
| 150 ms | 82.2% | 17.8% | 0% |
| 220 ms | 82.0% | 18.0% | 0% |
| 280 ms | 82.4% | 17.6% | 0% |
| 300 ms | 82.0% | 17.6% | 0.4% |

The server test now also requires 220 and 280 ms to be within 2 points of 30 ms. A dishonest client still gains at most the 150 ms cap; it learns nothing new by pressing later, because the ball path is sent before the release anyway.

## Not decided here

The outcome table is a placeholder (README step 5 replaces it). Field placement, tactics, spectators, save and continue are all for the match center.
