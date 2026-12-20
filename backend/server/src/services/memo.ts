import { tournamentOf } from '@arena/tournament';
import type { Db } from '../db/client';

// A small per-process cache for reads that cannot change, or only rarely and harmlessly, during a
// request burst (ROADMAP P7-01 follow-up, owner decision 20 December 2026; docs/adr/0055). Each
// entry lives at most `ttlMs`; concurrent loads of one key share a single query; a failed load is
// not kept. Never used for anything a simulation or a payment of game money reads.

interface Entry<T> {
  at: number;
  value: Promise<T>;
}

export class Memo<T> {
  private readonly entries = new Map<string, Entry<T>>();
  constructor(
    private readonly ttlMs: number,
    private readonly max = 5_000,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && this.now() - hit.at < this.ttlMs) return hit.value;
    const value = load();
    this.entries.set(key, { at: this.now(), value });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    // Bounded: the oldest entries go first (a Map keeps insertion order).
    while (this.entries.size > this.max) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
    return value;
  }

  forget(key: string) {
    this.entries.delete(key);
  }
}

/** A season's tournament id never changes once created (only a found one is kept). */
const tournamentIds = new Memo<string | null>(60 * 60_000);
export async function tournamentFor(db: Db, seasonId: string): Promise<string | null> {
  const id = await tournamentIds.get(seasonId, () => tournamentOf(db, seasonId));
  if (id === null) tournamentIds.forget(seasonId); // not created yet: ask again next time
  return id;
}
