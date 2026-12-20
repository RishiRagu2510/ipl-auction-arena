// The auction commentator (owner decisions, 20 December 2026): key moments only, in English.
import type { PlayerSummary, ServerEvent } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { bestVoice, Commentator, type Line, Speaker, spokenLakh } from '../src/auction/commentary';
import type { AuctionView } from '../src/auction/state';

const TEAMS: Record<number, string> = { 1: 'CSK', 3: 'MI', 8: 'PBKS' };
const rinku: PlayerSummary = {
  playerId: 19,
  name: 'Rinku Singh',
  role: 'BAT',
  country: 'India',
  isOverseas: false,
  isCapped: true,
  basePrice: 200,
  auctionSet: 1,
  setCode: 'BA1',
};
const ev = (type: string, payload: object) =>
  ({ v: 1, seq: 1, at: 0, type, payload }) as unknown as ServerEvent;
const view = (current: { franchiseId: number; amount: number } | null) =>
  ({ lot: { lotId: 'L1', player: rinku, current } }) as unknown as AuctionView;
const opened = ev('lot.opened', {
  lotId: 'L1',
  player: rinku,
  deadline: 0,
  arenaRecord: null,
  preload: [],
});
const bid = (franchiseId: number, amount: number) =>
  ev('bid.placed', { lotId: 'L1', franchiseId, amount, deadline: 0 });

describe('the commentator', () => {
  it('introduces the player, with the set the first time', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    const line = c.on(opened, null, view(null));
    expect(line?.text).toMatch(
      /^Set 1, capped batters 1\. .+: Rinku Singh, batter, base price ₹2 Cr\.$/,
    );
    expect(line?.speech).toBe('Next!');
    // The next player of the same set: no set line.
    const next = c.on(
      ev('lot.opened', {
        lotId: 'L2',
        player: { ...rinku, playerId: 20, name: 'Shubman Gill' },
        deadline: 0,
        arenaRecord: null,
        preload: [],
      }),
      null,
      null,
    );
    expect(next?.text).not.toContain('Set 1');
  });

  it('calls only the first bid of a player; every later bid is quiet, however big', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    c.on(opened, null, null);
    expect(c.on(bid(1, 200), null, null)?.text).toBe('CSK open the bidding at ₹2 Cr.');
    for (const [f, amount] of [
      [3, 220],
      [1, 240],
      [3, 260],
      [1, 280],
      [3, 500],
      [8, 1050],
    ] as const)
      expect(c.on(bid(f, amount), null, null)).toBeNull();
    // The next player: his first bid is called again.
    c.on(
      ev('lot.opened', {
        lotId: 'L2',
        player: { ...rinku, playerId: 20, name: 'Shubman Gill' },
        deadline: 0,
        arenaRecord: null,
        preload: [],
      }),
      null,
      null,
    );
    expect(
      c.on(ev('bid.placed', { lotId: 'L2', franchiseId: 8, amount: 200, deadline: 0 }), null, null)
        ?.text,
    ).toBe('PBKS open the bidding at ₹2 Cr.');
  });

  it('going once with the leader and price, going twice; no bids yet', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    c.on(opened, null, null);
    expect(
      c.on(
        ev('lot.going', { lotId: 'L1', stage: 'ONCE' }),
        null,
        view({ franchiseId: 3, amount: 575 }),
      )?.text,
    ).toBe('Going once, at ₹5.75 Cr, to MI…');
    expect(
      c.on(
        ev('lot.going', { lotId: 'L1', stage: 'TWICE' }),
        null,
        view({ franchiseId: 3, amount: 575 }),
      )?.text,
    ).toBe('Going twice…');
    expect(c.on(ev('lot.going', { lotId: 'L1', stage: 'ONCE' }), null, view(null))?.text).toBe(
      'No bids yet for Rinku Singh…',
    );
  });

  it('sold, a big buy, right to match, unsold', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    const before = view({ franchiseId: 3, amount: 575 });
    const sold = (price: number, source = 'AUCTION') =>
      c.on(
        ev('lot.sold', { lotId: 'L1', playerId: 19, franchiseId: 3, price, source }),
        before,
        null,
      )?.text;
    expect(sold(575)).toBe('Sold! Rinku Singh to MI for ₹5.75 Cr.');
    expect(sold(900)).toBe('Sold! Rinku Singh to MI for ₹9 Cr. What a buy!');
    expect(sold(575, 'RTM')).toBe('Right to match! Rinku Singh goes to MI for ₹5.75 Cr.');
    expect(c.on(ev('lot.unsold', { lotId: 'L1', playerId: 19 }), before, null)?.text).toBe(
      'Rinku Singh goes unsold.',
    );
  });

  it('the voice says one word for each moment (owner, 20 December 2026)', () => {
    const c = new Commentator((id) => TEAMS[id] as string);
    const before = view({ franchiseId: 3, amount: 575 });
    const said = [
      c.on(opened, null, null),
      c.on(bid(1, 200), null, null),
      c.on(ev('lot.going', { lotId: 'L1', stage: 'ONCE' }), null, before),
      c.on(ev('lot.going', { lotId: 'L1', stage: 'TWICE' }), null, before),
      c.on(
        ev('lot.sold', {
          lotId: 'L1',
          playerId: 19,
          franchiseId: 3,
          price: 575,
          source: 'AUCTION',
        }),
        before,
        null,
      ),
      c.on(
        ev('lot.sold', { lotId: 'L1', playerId: 19, franchiseId: 3, price: 575, source: 'RTM' }),
        before,
        null,
      ),
      c.on(ev('lot.unsold', { lotId: 'L1', playerId: 19 }), before, null),
    ].map((l) => l?.speech);
    expect(said).toEqual(['Next!', 'Open!', 'Once!', 'Twice!', 'Sold!', 'Matched!', 'Unsold!']);
    for (const w of said) expect(w?.split(' ')).toHaveLength(1);
  });

  it('says amounts in words', () => {
    expect(spokenLakh(75)).toBe('75 lakh');
    expect(spokenLakh(200)).toBe('2 crore');
    expect(spokenLakh(575)).toBe('5.75 crore');
    expect(spokenLakh(1050)).toBe('10.5 crore');
  });

  it('picks the sweetest English voice: Indian English, natural, female; never a non-English one', () => {
    const v = (name: string, lang: string) => ({ name, lang });
    expect(
      bestVoice([
        v('Rishi', 'en-IN'),
        v('Daniel', 'en-GB'),
        v('Isha (Enhanced)', 'en-IN'),
        v('Lekha', 'hi-IN'),
      ])?.name,
    ).toBe('Isha (Enhanced)');
    expect(
      bestVoice([v('Google US English', 'en-US'), v('Google UK English Female', 'en-GB')])?.name,
    ).toBe('Google UK English Female');
    expect(bestVoice([v('Lekha', 'hi-IN')])).toBeNull();
  });
});

describe('the voice lets each sentence finish (owner, 20 December 2026)', () => {
  type Fake = { text: string; onend: (() => void) | null; onerror: (() => void) | null };
  const setup = () => {
    const spoken: Fake[] = [];
    let cancelled = 0;
    const synth = {
      speak: (u: SpeechSynthesisUtterance) => void spoken.push(u as unknown as Fake),
      cancel: () => void cancelled++,
      getVoices: () => [],
    };
    const speaker = new Speaker(
      () => synth,
      (text) => ({ text, onend: null, onerror: null }) as unknown as SpeechSynthesisUtterance,
    );
    const finish = () => spoken.at(-1)?.onend?.();
    return { speaker, spoken, finish, cancelled: () => cancelled };
  };
  const line = (kind: Line['kind'], speech: string): Line => ({ kind, speech, text: speech });

  it('a new line waits for the one being said, then follows it', () => {
    const { speaker, spoken, finish, cancelled } = setup();
    speaker.say(line('player', 'Next up, Rinku Singh.'));
    speaker.say(line('bid', 'CSK open the bidding.'));
    expect(spoken.map((u) => u.text)).toEqual(['Next up, Rinku Singh.']);
    expect(cancelled()).toBe(0); // nothing is cut off
    finish();
    expect(spoken.map((u) => u.text)).toEqual(['Next up, Rinku Singh.', 'CSK open the bidding.']);
  });

  it('a waiting "going" line is dropped once the player is sold; the sale is said', () => {
    const { speaker, spoken, finish } = setup();
    speaker.say(line('bid', 'CSK open the bidding.'));
    speaker.say(line('going', 'Going once.'));
    speaker.say(line('going', 'Going twice.')); // replaces "going once" while it waits
    expect(speaker.queue.map((l) => l.speech)).toEqual(['Going twice.']);
    speaker.say(line('result', 'Sold! Rinku Singh to CSK.'));
    expect(speaker.queue.map((l) => l.speech)).toEqual(['Sold! Rinku Singh to CSK.']);
    finish();
    expect(spoken.at(-1)?.text).toBe('Sold! Rinku Singh to CSK.');
  });

  it('never lets more than two lines wait, and stops at once when switched off', () => {
    const { speaker, cancelled } = setup();
    speaker.say(line('player', 'One.'));
    speaker.say(line('result', 'Two.'));
    speaker.say(line('result', 'Three.'));
    speaker.say(line('round', 'Four.'));
    expect(speaker.queue.map((l) => l.speech)).toEqual(['Three.', 'Four.']);
    speaker.stop();
    expect(speaker.queue).toEqual([]);
    expect(cancelled()).toBe(1);
  });

  it('a line that waited too long is skipped, never said late (owner: no voice after the moment)', () => {
    let clock = 0;
    const spoken: { text: string; onend: (() => void) | null }[] = [];
    const speaker = new Speaker(
      () => ({ speak: (u) => void spoken.push(u as never), cancel: () => {}, getVoices: () => [] }),
      (text) => ({ text, onend: null, onerror: null }) as unknown as SpeechSynthesisUtterance,
      () => clock,
    );
    const said = () => spoken.map((u) => u.text);
    speaker.say(line('player', 'Next, Rinku Singh. Base 2 crore.'));
    clock = 500;
    speaker.say(line('bid', 'CSK open at 2 crore.'));
    clock = 1500; // the bid call waited 1 s: still fresh, so it is said
    spoken.at(-1)?.onend?.();
    expect(said().at(-1)).toBe('CSK open at 2 crore.');
    clock = 2000;
    speaker.say(line('going', 'Going once, 5 crore, CSK.'));
    clock = 3500; // the going call waited 1.5 s: out of date, so it is skipped
    spoken.at(-1)?.onend?.();
    expect(said()).toEqual(['Next, Rinku Singh. Base 2 crore.', 'CSK open at 2 crore.']);
    // With nothing being said, a new line is said at once.
    speaker.say(line('result', 'Sold! Rinku Singh, CSK, 5 crore.'));
    expect(said().at(-1)).toBe('Sold! Rinku Singh, CSK, 5 crore.');
  });
});
