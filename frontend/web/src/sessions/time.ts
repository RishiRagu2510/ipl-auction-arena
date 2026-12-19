// Time helpers for scheduled sessions (P3-03). Sessions are stored as instants; each person picks
// and sees them in their own time zone (the browser's).

/** The instant for a datetime-local input value, or null if it is not a time. */
export function startsAtFrom(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const t = new Date(y, mo - 1, d, h, mi).getTime();
  return Number.isNaN(t) ? null : t;
}

/** A datetime-local input value for an instant, in this browser's time zone. */
export function localInputValue(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "Thu 24 Dec, 20:30 · in 3 hours", in this browser's time zone. */
export function sessionWhen(ms: number, now = Date.now()): string {
  const date = new Date(ms).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  const mins = Math.round((ms - now) / 60_000);
  const rel =
    mins < 60
      ? `in ${mins} minute${mins === 1 ? '' : 's'}`
      : mins < 48 * 60
        ? `in ${Math.round(mins / 60)} hours`
        : `in ${Math.round(mins / (24 * 60))} days`;
  return `${date} · ${rel}`;
}

/** The VAPID public key (base64url) as the bytes PushManager.subscribe wants. */
export function urlBase64ToBytes(key: string): Uint8Array<ArrayBuffer> {
  const b64 = (key + '='.repeat((4 - (key.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
