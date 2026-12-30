// The "auction is over" screen stays for 10 minutes (owner decision, 30 December 2026; docs/adr/0082),
// so everyone can look at the squads. Only this screen waits: the server has the trade window open within
// seconds. Each person moves on alone, by himself with Continue or when the time is up.
import { useEffect, useState } from 'react';
import type { AuctionView } from './state';

export const STAY_MS = 10 * 60_000;

/** The view to show: still the finished auction while the time runs and only the trade window is next. */
export function heldView(
  v: AuctionView | null,
  until: number | null,
  now: number,
): AuctionView | null {
  if (v?.phase !== 'TRADES' || until === null || now >= until) return v;
  return { ...v, phase: 'AUCTION', finished: true, lot: null };
}

/** "9:41" */
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Kept for this browser tab, so a reload does not start it again or end it.
const keyOf = (leagueId: string, seasonNo: number) => `after-auction:${leagueId}:${seasonNo}`;
function read(key: string): number | null {
  try {
    const x = sessionStorage.getItem(key);
    return x === null ? null : Number(x);
  } catch {
    return null;
  }
}
function write(key: string, until: number) {
  try {
    sessionStorage.setItem(key, String(until));
  } catch {
    // Storage may be unavailable (private mode): it lasts until a reload.
  }
}

/** The room's view with the finished auction kept on show, when it moves on, and moving on now. */
export function useAfterAuction(leagueId: string, v: AuctionView | null) {
  const key = v ? keyOf(leagueId, v.seasonNo) : null;
  const [kept, setKept] = useState<{ key: string; until: number } | null>(null);
  const [, again] = useState(0);
  const until = key === null ? null : kept?.key === key ? kept.until : read(key);
  const over = Boolean(v?.finished);
  useEffect(() => {
    if (!key || !over || until !== null) return;
    const to = Date.now() + STAY_MS;
    write(key, to);
    setKept({ key, until: to });
  }, [key, over, until]);
  useEffect(() => {
    const left = until === null ? 0 : until - Date.now();
    if (left <= 0) return;
    const t = setTimeout(() => again((n) => n + 1), left + 50);
    return () => clearTimeout(t);
  }, [until]);
  const shown = heldView(v, until, Date.now());
  return {
    view: shown,
    /** Set once the trade window is open behind this screen. */
    opensAt: shown === v ? null : until,
    leave: () => {
      if (!key) return;
      write(key, 0);
      setKept({ key, until: 0 });
    },
  };
}
