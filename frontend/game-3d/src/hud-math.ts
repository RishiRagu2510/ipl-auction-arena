// The spike HUD's arithmetic (P6-01), kept apart so it can be tested without a browser.

/** The meter spans the release to 250 ms after contact. */
const AFTER_CONTACT_MS = 250;

export function meterPosition(now: number, releaseAt: number, contactAt: number): number {
  const span = contactAt + AFTER_CONTACT_MS - releaseAt;
  return Math.min(1, Math.max(0, (now - releaseAt) / span));
}

export function meterZones(
  releaseAt: number,
  contactAt: number,
  t: { perfectMs: number; goodMs: number },
): { perfect: [number, number]; good: [number, number] } {
  const at = (ms: number) => meterPosition(contactAt + ms, releaseAt, contactAt);
  return { perfect: [at(-t.perfectMs), at(t.perfectMs)], good: [at(-t.goodMs), at(t.goodMs)] };
}

/** A pointer offset from the radar's centre (y down) as an aim: 0 up, 90 right, whole degrees. */
export function aimFromPointer(dx: number, dy: number): number {
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return ((Math.round(deg) % 360) + 360) % 360;
}

/** A tap on the pitch map (top: the batter's stumps; 12 m long, 2.4 m wide) as line and length. */
export function pickFromMap(
  x: number,
  y: number,
  width: number,
  height: number,
): { lineCm: number; lengthM: number } {
  const share = (v: number, size: number) =>
    Number.isFinite(v / size) ? Math.min(1, Math.max(0, v / size)) : 0.5;
  const fx = share(x, width);
  const fy = share(y, height);
  return { lineCm: Math.round((fx - 0.5) * 240), lengthM: Math.round(fy * 12) };
}
