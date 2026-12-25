// One API client and one sign-in client for the whole app (same origin: /api, or VITE_API_URL).
import { createApi, createAuthClient } from '@arena/sdk';

const origin = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
export const api = createApi(origin ? { base: origin } : {});
export const auth = createAuthClient(origin ? { base: origin } : {});

/** Lakh as people read it: ₹75 L, ₹2 Cr, ₹12.5 Cr (integers in, words out). */
export function formatLakh(lakh: number): string {
  if (lakh < 100) return `₹${lakh} L`;
  const crore = lakh / 100;
  return `₹${Number.isInteger(crore) ? crore : crore.toFixed(2).replace(/0$/, '')} Cr`;
}

export const PHASE_WORDS: Record<string, string> = {
  SETUP: 'Getting ready',
  RETENTION: 'Retention',
  AUCTION: 'Auction',
  TRADES: 'Trade window',
  LEAGUE_STAGE: 'League stage',
  PLAYOFFS: 'Playoffs',
  COMPLETE: 'Season complete',
  ARCHIVED: 'Archived',
};
