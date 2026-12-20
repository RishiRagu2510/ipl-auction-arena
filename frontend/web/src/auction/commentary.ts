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
  /** What the line is about: decides which waiting lines a newer one makes stale. */
  kind: 'player' | 'bid' | 'going' | 'result' | 'round';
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
          speech: `${intro}Next, ${p.name}. Base ${spokenLakh(p.basePrice)}.`,
          kind: 'player',
        };
      }
      case 'bid.placed': {
        // Only the first bid of a player is called (owner, 20 December 2026).
        if (e.payload.lotId !== this.lotId || this.opened) return null;
        this.opened = true;
        const t = this.team(e.payload.franchiseId);
        return {
          text: `${t} open the bidding at ${formatLakh(e.payload.amount)}.`,
          speech: `${t} open at ${spokenLakh(e.payload.amount)}.`,
          kind: 'bid',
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
                speech: 'No bids yet.',
                kind: 'going',
              }
            : null;
        const t = this.team(lot.current.franchiseId);
        return once
          ? {
              text: `Going once, at ${formatLakh(lot.current.amount)}, to ${t}…`,
              speech: `Going once, ${spokenLakh(lot.current.amount)}, ${t}.`,
              kind: 'going',
            }
          : { text: 'Going twice…', speech: 'Going twice!', kind: 'going' };
      }
      case 'lot.sold': {
        const lot = before?.lot;
        const name = lot?.lotId === e.payload.lotId ? lot.player.name : 'The player';
        const base = lot?.lotId === e.payload.lotId ? lot.player.basePrice : e.payload.price;
        const t = this.team(e.payload.franchiseId);
        if (e.payload.source === 'RTM')
          return {
            text: `Right to match! ${name} goes to ${t} for ${formatLakh(e.payload.price)}.`,
            speech: `Right to match! ${name}, ${t}, ${spokenLakh(e.payload.price)}.`,
            kind: 'result',
          };
        const flourish = e.payload.price >= base * 4 ? ' What a buy!' : '';
        return {
          text: `Sold! ${name} to ${t} for ${formatLakh(e.payload.price)}.${flourish}`,
          speech: `Sold! ${name}, ${t}, ${spokenLakh(e.payload.price)}.${flourish}`,
          kind: 'result',
        };
      }
      case 'lot.unsold': {
        const lot = before?.lot;
        const name = lot?.lotId === e.payload.lotId ? lot.player.name : 'The player';
        return { text: `${name} goes unsold.`, speech: `${name}, unsold.`, kind: 'result' };
      }
      case 'auction.accelerated': {
        const line = `The accelerated round! ${e.payload.lots} unsold players come back.`;
        return { text: line, speech: line, kind: 'round' };
      }
      case 'auction.finished': {
        const line = "And that's the end of the auction. What a night!";
        return { text: line, speech: line, kind: 'round' };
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

/** Lines a newer line makes stale while they still wait: they would describe a moment now past. */
const STALE: Record<Line['kind'], Line['kind'][]> = {
  player: ['bid', 'going'],
  bid: [],
  going: ['going'],
  result: ['bid', 'going'],
  round: ['bid', 'going'],
};
/** At most this many lines wait; beyond it the oldest waiting line is dropped. */
const MAX_WAITING = 2;
/**
 * How long a line may wait and still be worth saying (owner: the voice must not come after the
 * moment). A going call is out of date within a second; a sale or a new player keeps a little
 * longer. A line older than this is skipped, never said late.
 */
const FRESH_MS: Record<Line['kind'], number> = {
  going: 1000,
  bid: 1500,
  player: 2500,
  result: 3000,
  round: 5000,
};

interface Synth {
  speak(u: SpeechSynthesisUtterance): void;
  cancel(): void;
  getVoices(): SpeechSynthesisVoice[];
}

/**
 * Speaks lines one after another, each to its end (owner: "give the time to complete the
 * sentence"). A new line waits for the one being said; waiting lines that a newer one makes stale
 * (a "going once" after the sale) are dropped, so the voice never falls behind the auction.
 */
export class Speaker {
  private waiting: { line: Line; at: number }[] = [];
  private speaking = false;
  private guard: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly synth: () => Synth | null,
    private readonly makeUtterance: (text: string) => SpeechSynthesisUtterance = (t) =>
      new SpeechSynthesisUtterance(t),
    private readonly now: () => number = () => Date.now(),
  ) {}

  say(line: Line): void {
    const stale = STALE[line.kind];
    this.waiting = this.waiting.filter((w) => !stale.includes(w.line.kind));
    this.waiting.push({ line, at: this.now() });
    while (this.waiting.length > MAX_WAITING) this.waiting.shift();
    if (!this.speaking) this.next();
  }

  /** Lines still waiting (tests). */
  get queue(): readonly Line[] {
    return this.waiting.map((w) => w.line);
  }

  stop(): void {
    this.waiting = [];
    this.speaking = false;
    if (this.guard) clearTimeout(this.guard);
    try {
      this.synth()?.cancel();
    } catch {
      // nothing to stop
    }
  }

  private next(): void {
    // Skip what has gone out of date while it waited.
    while (this.waiting[0] && this.now() - this.waiting[0].at > FRESH_MS[this.waiting[0].line.kind])
      this.waiting.shift();
    const line = this.waiting.shift()?.line;
    const synth = this.synth();
    if (!line || !synth) {
      this.speaking = false;
      return;
    }
    this.speaking = true;
    try {
      const u = this.makeUtterance(line.speech);
      const voice = bestVoice(synth.getVoices());
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? 'en-IN';
      u.pitch = 1.1; // a little lighter and more musical
      u.rate = 1.2; // brisk, to keep up with a live auction (owner: too slow at 0.98)
      const done = () => {
        if (this.guard) clearTimeout(this.guard);
        this.guard = null;
        this.next();
      };
      u.onend = done;
      u.onerror = done;
      // Some browsers forget to say a line has ended: move on after a generous wait.
      this.guard = setTimeout(done, 12_000);
      synth.speak(u);
    } catch {
      this.speaking = false;
    }
  }
}

const speaker = new Speaker(() => (typeof window === 'undefined' ? null : window.speechSynthesis));

/** Says a line after the one being said ends (the text strip shows it at once). */
export function speak(line: Line): void {
  speaker.say(line);
}

export function stopSpeaking(): void {
  speaker.stop();
}
