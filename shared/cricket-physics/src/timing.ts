// Shot timing, judged by the server (README "A live 3D match between two owners, fair despite
// network lag"; ROADMAP P6-01; docs/adr/0054). All times are server epoch milliseconds. The window
// sizes are planning values to tune in playtests.

export interface TimingConfig {
  /** Half-width of the PERFECT window around the contact time. */
  perfectMs: number;
  /** Half-width of the GOOD window. */
  goodMs: number;
  /** Inputs received after contact time plus this are dropped. */
  lateGraceMs: number;
  /** How far before arrival a client may claim it pressed. */
  maxCompensationMs: number;
}
export type Judgement = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'MISSED';

/**
 * The README's planning values. The late grace is the GOOD window plus the lag allowance (owner
 * decision, 20 December 2026, after the P6-01 fairness test; docs/adr/0054): with 150 ms it
 * dropped honest late-side presses above about 160 ms round trip.
 */
export const SPIKE_TIMING: TimingConfig = Object.freeze({
  perfectMs: 40,
  goodMs: 100,
  lateGraceMs: 250,
  maxCompensationMs: 150,
});

/**
 * stampedAt:  the client's estimate of server time when it pressed (from its server clock)
 * receivedAt: the server's own clock when the message arrived
 * contactAt:  when the ball reaches the batter, from the scheduled release time plus flight time
 */
export function judgeShot(
  stampedAt: number,
  receivedAt: number,
  contactAt: number,
  cfg: TimingConfig,
): { judgement: Judgement; deltaMs: number } {
  if (receivedAt > contactAt + cfg.lateGraceMs)
    return { judgement: 'MISSED', deltaMs: Number.POSITIVE_INFINITY };
  // A press cannot happen in the future, and cannot be older than the allowed compensation.
  const trusted = Math.min(receivedAt, Math.max(stampedAt, receivedAt - cfg.maxCompensationMs));
  const deltaMs = trusted - contactAt; // negative = early, positive = late
  const a = Math.abs(deltaMs);
  const judgement: Judgement =
    a <= cfg.perfectMs ? 'PERFECT' : a <= cfg.goodMs ? 'GOOD' : deltaMs < 0 ? 'EARLY' : 'LATE';
  return { judgement, deltaMs };
}
