// Join limits (README "Wrong code or password"; ADR 0017). Counters live in Valkey; the server
// provides the store. Windows are fixed: they start at the first failure.

export interface AttemptRule {
  /** Failures allowed in the window; the last of them starts the lock. */
  limit: number;
  windowSeconds: number;
  lockSeconds: number;
}

/** README defaults; the per-IP limit of 50 is the owner's choice (17 December 2026). */
export const JOIN_LIMITS = {
  account: { limit: 5, windowSeconds: 15 * 60, lockSeconds: 15 * 60 },
  ip: { limit: 50, windowSeconds: 15 * 60, lockSeconds: 15 * 60 },
} as const satisfies Record<string, AttemptRule>;

/** One join attempt: who, which code and from where. */
export interface JoinAttemptKey {
  userId: string;
  roomCode: string;
  ip: string;
}

/** The counter store (Valkey in the server). */
export interface JoinAttempts {
  /** True when this account and code, or this IP, is locked. */
  isBlocked(key: JoinAttemptKey): Promise<boolean>;
  recordFailure(key: JoinAttemptKey): Promise<void>;
  /** After a successful join: clears the account's counter for that code (the IP's stays). */
  clearAccount(key: JoinAttemptKey): Promise<void>;
}

/**
 * The part of an address that identifies one network: the whole IPv4 address, or the first 64
 * bits of an IPv6 address (one home or phone usually gets a whole /64, so counting single IPv6
 * addresses would let one person rotate past the limit).
 */
export function networkOf(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip.trim());
  if (v4) return v4[1] as string;
  const raw = ip.trim().toLowerCase().split('%')[0] as string;
  if (!/^[0-9a-f:]+$/.test(raw) || !raw.includes(':')) return `other:${raw}`;
  const [head = '', tail = ''] = raw.split('::') as [string, string?];
  const h = head ? head.split(':') : [];
  const t = raw.includes('::') && tail ? tail.split(':') : [];
  const groups = raw.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h;
  return `${groups
    .slice(0, 4)
    .map((g) => Number.parseInt(g || '0', 16).toString(16))
    .join(':')}::/64`;
}
