// The 3D feasibility test (ROADMAP P6-01 "go" conditions; docs/adr/0054), through the real server
// and its artificial lag. Honest simulated players with human timing errors (the same errors at
// every round trip, so only the lag differs) must reach the PERFECT window at 150 ms (and up to
// 280 ms) about as often as at 30 ms (within 2 percentage points). A forced disconnect: the ball is left alone,
// the batter rejoins and play goes on; a bowler gone while picking is covered by the AI.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { httpClient } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';
import { SpikePlayer } from './support/spike-player';

let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    DEV_SPIKE: '1',
    DEV_SPIKE_GAP_MS: '200',
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws']), port: 0 },
    { env, email, logger: false },
  );
}, 60_000);
afterAll(async () => {
  const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await app.valkey.del(...keys);
  await app?.stop();
  await tdb?.drop();
});

let n = 0;
const member = () =>
  httpClient(app.url, inbox).player(`spike${++n}@example.test`, `Spike Player ${n}`);

/** A human's timing error: normal, mean 0, SD 30 ms (seeded; the same for every round trip). */
function humanErrors(seed: number, count: number): number[] {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) + 1) / 4294967297;
  };
  return Array.from({ length: count }, () =>
    Math.round(30 * Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u())),
  );
}

const PLAYERS = 20;
const DELIVERIES = 25;
const RTTS = [20, 30, 80, 150, 220, 280, 300];

describe('the 3D feasibility test (P6-01)', () => {
  it('fair under lag: PERFECT at 150 ms round trip within 2 points of 30 ms', async () => {
    const cookies = await Promise.all(Array.from({ length: PLAYERS }, () => member()));
    const errors = cookies.map((_, i) => humanErrors(1000 + i, DELIVERIES));
    const runs = await Promise.all(
      RTTS.map(async (rtt) => {
        const results = await Promise.all(
          cookies.map(async (cookie, i) => {
            const p = await SpikePlayer.open({
              url: app.url,
              cookie,
              lag: rtt,
              jitter: 10,
              skewMs: 3_000 - 300 * i, // every phone's clock is off by a different amount
            });
            await p.syncClock();
            p.pressError = (no) => errors[i]?.[no - 1] ?? 0;
            p.send({ t: 'join', room: `fair-${rtt}-${i}`, role: 'SOLO' });
            await p.next('joined');
            await p.next('result', (m) => m.deliveryNo === DELIVERIES, 120_000);
            p.close();
            return p.received.flatMap((m) => (m.t === 'result' ? [m] : []));
          }),
        );
        const all = results.flat();
        const share = (j: string) => all.filter((r) => r.judgement === j).length / all.length;
        return {
          rtt,
          balls: all.length,
          perfect: share('PERFECT'),
          good: share('GOOD'),
          missed: share('MISSED'),
        };
      }),
    );
    const at = (rtt: number) => runs.find((r) => r.rtt === rtt) as (typeof runs)[number];
    console.log(
      runs
        .map(
          (r) =>
            `${r.rtt} ms: ${r.balls} balls, PERFECT ${(100 * r.perfect).toFixed(1)}%, GOOD ${(100 * r.good).toFixed(1)}%, MISSED ${(100 * r.missed).toFixed(1)}%`,
        )
        .join('\n'),
    );
    if (process.env.SPIKE_REPORT)
      writeFileSync(process.env.SPIKE_REPORT, JSON.stringify(runs, null, 2));
    for (const r of runs) expect(r.balls).toBe(PLAYERS * DELIVERIES);
    // The go condition, and the README's promise up to 280 ms (with the 250 ms late grace the owner
    // chose on 20 December 2026).
    for (const rtt of [150, 220, 280])
      expect(Math.abs(at(rtt).perfect - at(30).perfect)).toBeLessThanOrEqual(0.02);
    // About 82% of N(0, 30) lies within ±40 ms: the honest player at 30 ms is near that.
    expect(at(30).perfect).toBeGreaterThan(0.7);
  }, 300_000);

  it('a forced disconnect: the ball is left, the batter rejoins, the AI covers a missing bowler', async () => {
    const [batCookie, bowlCookie] = await Promise.all([member(), member()]);
    const bat = await SpikePlayer.open({ url: app.url, cookie: batCookie as string, lag: 150 });
    const bowl = await SpikePlayer.open({ url: app.url, cookie: bowlCookie as string, lag: 150 });
    await Promise.all([bat.syncClock(), bowl.syncClock()]);
    const pick = { lineCm: 0, lengthM: 6, paceKph: 140, movementCm: 0 };
    bowl.autoPick = () => pick;
    bowl.send({ t: 'join', room: 'drop', role: 'BOWL' });
    await bowl.next('joined');
    bat.send({ t: 'join', room: 'drop', role: 'BAT' });
    await bat.next('joined');

    // Ball 1: bowled by the bowler, played by the batter.
    const d1 = await bat.next('delivery', (m) => m.deliveryNo === 1);
    expect(d1.pickedBy).toBe('BOWLER');
    expect(d1.releaseAt - d1.contactAt).toBeLessThan(0);
    const r1 = await bowl.next('result', (m) => m.deliveryNo === 1);
    expect(r1.judgement).not.toBe('MISSED');

    // Ball 2: the batter's connection drops in flight. The ball is left alone.
    await bat.next('delivery', (m) => m.deliveryNo === 2);
    bat.kill();
    const r2 = await bowl.next('result', (m) => m.deliveryNo === 2);
    expect(r2.judgement).toBe('MISSED');
    expect(r2.runs).toBe(0);

    // He comes back: same room, same score.
    const back = await SpikePlayer.open({ url: app.url, cookie: batCookie as string, lag: 150 });
    await back.syncClock();
    back.send({ t: 'join', room: 'drop', role: 'BAT' });
    const joined = await back.next('joined');
    expect(joined.score.balls).toBe(2);
    expect(joined.score).toEqual(r2.score);
    const r3 = await back.next('result', (m) => m.deliveryNo >= 3, 30_000);

    // The bowler drops while picking: the AI picks, and the batter still gets the ball.
    bowl.autoPick = null;
    const asked = await bowl.next('pick_now', (m) => m.deliveryNo > r3.deliveryNo, 30_000);
    bowl.kill();
    const d = await back.next('delivery', (m) => m.deliveryNo === asked.deliveryNo);
    expect(d.pickedBy).toBe('AI');
    back.close();
  }, 120_000);

  it('the server decides: bad picks, presses by the wrong side, a stolen seat, a lying stamp', async () => {
    const [a, b, c] = await Promise.all([member(), member(), member()]);
    const bat = await SpikePlayer.open({ url: app.url, cookie: a as string });
    const bowl = await SpikePlayer.open({ url: app.url, cookie: b as string });
    await Promise.all([bat.syncClock(), bowl.syncClock()]);
    bat.pressError = () => null;
    bowl.send({ t: 'join', room: 'rules', role: 'BOWL' });
    await bowl.next('joined');
    bat.send({ t: 'join', room: 'rules', role: 'BAT' });
    await bat.next('joined');
    const ask = await bowl.next('pick_now');
    // Outside the pitch map (schema), then the wrong side pressing.
    bowl.send({
      t: 'pick',
      deliveryNo: ask.deliveryNo,
      pick: { lineCm: 0, lengthM: 20, paceKph: 140, movementCm: 0 },
    });
    expect((await bowl.next('error')).message).toMatch(/bad message/);
    bat.send({
      t: 'pick',
      deliveryNo: ask.deliveryNo,
      pick: { lineCm: 0, lengthM: 6, paceKph: 140, movementCm: 0 },
    });
    expect((await bat.next('error')).message).toMatch(/only the bowler/);
    // Someone else cannot take the batter's seat.
    const thief = await SpikePlayer.open({ url: app.url, cookie: c as string });
    thief.send({ t: 'join', room: 'rules', role: 'BAT' });
    expect((await thief.next('error')).message).toMatch(/taken/);
    thief.close();
    // A press stamped 500 ms before it was really made gains at most the 150 ms cap.
    bowl.send({
      t: 'pick',
      deliveryNo: ask.deliveryNo,
      pick: { lineCm: 0, lengthM: 6, paceKph: 140, movementCm: 0 },
    });
    const d = await bat.next('delivery');
    await new Promise((r) => setTimeout(r, Math.max(0, d.contactAt + 100 - bat.serverNow())));
    bat.send({
      t: 'press',
      deliveryNo: d.deliveryNo,
      stampedAt: bat.serverNow() - 500,
      shot: 'DRIVE',
      aimDeg: 0,
    });
    const r = await bat.next('result');
    expect(r.deltaMs).not.toBeNull();
    expect(r.deltaMs as number).toBeGreaterThanOrEqual(100 - 150 - 15);
    bat.close();
    bowl.close();
    // Not signed in: refused.
    const anon = await SpikePlayer.open({ url: app.url, cookie: '' });
    expect((await anon.next('error')).message).toMatch(/not signed in/);
  }, 60_000);
});
