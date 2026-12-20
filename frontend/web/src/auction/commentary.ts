// The auction commentator (owner decisions, 20 December 2026): English, auctioneer style, and only
// these moments: the next player and his base price (with the set when a new one starts), the first
// bid, going once and twice, and the result (sold, right to match or unsold). Shown as text and
// spoken in the sweetest voice the browser has; off by default, remembered on this device. The
// lines are chosen without chance: the same events give the same words.
import type { ServerEvent } from '@arena/contracts';
import { formatLakh } from '../client';
import type { AuctionView } from './state';
import { setName } from './state';

export interface Line {
  /** Shown in the commentary strip. */
  text: string;
  /** Read aloud: amounts in words the voice says well ("5.75 crore", "75 lakh"). */
  speech: string;
}

const ROLE: Record<string, string> = {
  BAT: 'batter',
  WK: 'wicketkeeper',
  AR: 'all-rounder',
  PACE: 'fast bowler',
  SPIN: 'spinner',
};

/** An amount as the voice should say it. */
export function spokenLakh(lakh: number): string {
  if (lakh < 100) return `${lakh} lakh`;
  const crore = lakh / 100;
  return `${Number.isInteger(crore) ? crore : crore.toFixed(2).replace(/0$/, '')} crore`;
}

/** A steady pick among phrasings, from the lot's id (no chance involved). */
function pick<T>(key: string, options: readonly T[]): T {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return options[h % options.length] as T;
}

export class Commentator {
  private lotId: string | null = null;
  private lastSet: number | null = null;
  private opened = false;

  constructor(private readonly team: (franchiseId: number) => string) {}

  /** The line for one event, or null when the commentator stays quiet. */
  on(e: ServerEvent, before: AuctionView | null, after: AuctionView | null): Line | null {
    switch (e.type) {
      case 'lot.opened': {
        const p = e.payload.player;
        this.lotId = e.payload.lotId;
        this.opened = false;
        const newSet = this.lastSet !== p.auctionSet;
        this.lastSet = p.auctionSet;
        const intro = newSet ? `Set ${p.auctionSet}, ${setName(p.setCode).toLowerCase()}. ` : '';
        const who = `${p.name}, ${p.isOverseas ? 'overseas ' : ''}${ROLE[p.role] ?? 'player'}`;
        const lead = pick(e.payload.lotId, ['Next up', 'On the block now', 'Here comes']);
        return {
          text: `${intro}${lead}: ${who}, base price ${formatLakh(p.basePrice)}.`,
          speech: `${intro}${lead}, ${who}. Base price ${spokenLakh(p.basePrice)}.`,
        };
      }
      case 'bid.placed': {
        // Only the first bid of a player is called (owner, 20 December 2026).
        if (e.payload.lotId !== this.lotId || this.opened) return null;
        this.opened = true;
        const t = this.team(e.payload.franchiseId);
        return {
          text: `${t} open the bidding at ${formatLakh(e.payload.amount)}.`,
          speech: `${t} open the bidding at ${spokenLakh(e.payload.amount)}.`,
        };
      }
      case 'lot.going': {
        const lot = after?.lot ?? before?.lot;
        if (!lot || lot.lotId !== e.payload.lotId) return null;
        const once = e.payload.stage === 'ONCE';
        if (!lot.current)
          return once
            ? {
                text: `No bids yet for ${lot.player.name}…`,
                speech: `No bids yet for ${lot.player.name}.`,
              }
            : null;
        const t = this.team(lot.current.franchiseId);
        return once
          ? {
              text: `Going once, at ${formatLakh(lot.current.amount)}, to ${t}…`,
              speech: `Going once, at ${spokenLakh(lot.current.amount)}, to ${t}.`,
            }
          : { text: 'Going twice…', speech: 'Going twice.' };
      }
      case 'lot.sold': {
        const lot = before?.lot;
        const name = lot?.lotId === e.payload.lotId ? lot.player.name : 'The player';
        const base = lot?.lotId === e.payload.lotId ? lot.player.basePrice : e.payload.price;
        const t = this.team(e.payload.franchiseId);
        if (e.payload.source === 'RTM')
          return {
            text: `Right to match! ${name} goes to ${t} for ${formatLakh(e.payload.price)}.`,
            speech: `Right to match! ${name} goes to ${t} for ${spokenLakh(e.payload.price)}.`,
          };
        const flourish = e.payload.price >= base * 4 ? ' What a buy!' : '';
        return {
          text: `Sold! ${name} to ${t} for ${formatLakh(e.payload.price)}.${flourish}`,
          speech: `Sold! ${name} to ${t} for ${spokenLakh(e.payload.price)}.${flourish}`,
        };
      }
      case 'lot.unsold': {
        const lot = before?.lot;
        const name = lot?.lotId === e.payload.lotId ? lot.player.name : 'The player';
        return { text: `${name} goes unsold.`, speech: `${name} goes unsold.` };
      }
      case 'auction.accelerated': {
        const line = `The accelerated round! ${e.payload.lots} unsold players come back.`;
        return { text: line, speech: line };
      }
      case 'auction.finished': {
        const line = "And that's the end of the auction. What a night!";
        return { text: line, speech: line };
      }
      default:
        return null;
    }
  }
}

const KEY = 'arena.commentary';

export function commentaryOn(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function setCommentaryOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Storage may be unavailable (private mode): the choice lasts for this page only.
  }
  if (!on) stopSpeaking();
}

/**
 * The sweetest voice this browser has (owner: "the voice should be melody"): a natural or enhanced
 * female English voice, Indian English first; otherwise any English voice.
 */
export function bestVoice<V extends { name: string; lang: string }>(
  voices: readonly V[],
): V | null {
  const score = (v: V) => {
    const n = v.name.toLowerCase();
    let s = 0;
    if (v.lang === 'en-IN') s += 4;
    if (/natural|neural|premium|enhanced/.test(n)) s += 3;
    if (/isha|veena|neerja|female|samantha|aria|jenny|sonia/.test(n)) s += 2;
    if (/google/.test(n)) s += 1;
    if (/\b(male|rishi|daniel|fred|alex|prabhat)\b/.test(n)) s -= 3;
    return s;
  };
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  return [...english].sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Says a line, warmly and unhurried; a new line replaces one still being said. */
export function speak(text: string): void {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voice = bestVoice(synth.getVoices());
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? 'en-IN';
    u.pitch = 1.15; // a little lighter and more musical
    u.rate = 0.98; // calm, so each line has room to breathe
    synth.speak(u);
  } catch {
    // No speech on this device: the text still shows.
  }
}

export function stopSpeaking(): void {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // nothing to stop
  }
}
