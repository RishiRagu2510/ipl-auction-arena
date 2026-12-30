// The pointer tour's words, what each points at, where its box goes, and what a person has seen
// (docs/adr/0084). Pure but for the browser's storage; tested in test/guide.test.ts.
export interface GuideStep {
  /** data-guide on the real element; on a phone one of several may be on show. */
  at: string;
  title: string;
  text: string;
}
export interface GuideScreen {
  id: string;
  /** Live: a clock may be running, so the page is not darkened. */
  live?: boolean;
  /** Only while this is on the page; else any of its steps will do. */
  needs?: string;
  steps: readonly GuideStep[];
}

/** In this order when several are on the page. */
export const SCREENS: readonly GuideScreen[] = [
  {
    id: 'HOME',
    steps: [
      {
        at: 'create',
        title: 'Start here',
        text: 'Give your league a name and a password, then press Create league. Computer teams fill the places your friends do not take.',
      },
      {
        at: 'join',
        title: 'Or join a friend',
        text: 'Got a room code and password from a friend? Enter them here.',
      },
    ],
  },
  {
    id: 'LEAGUE',
    steps: [
      {
        at: 'invite',
        title: 'Invite your friends',
        text: 'Copy the link and send it, with the room password. The code works every season.',
      },
      {
        at: 'teams',
        title: 'Pick your team',
        text: 'Yours is marked You. Before the first auction, press Switch beside a free team to take it.',
      },
      { at: 'enter', title: 'Go in', text: 'The auction and all your matches happen in the room.' },
    ],
  },
  {
    id: 'START',
    steps: [
      {
        at: 'start-auction',
        title: 'Start when all are here',
        text: 'Bidding begins at once, so wait for your friends first. Playing alone? Press it now.',
      },
    ],
  },
  {
    id: 'AUCTION',
    live: true,
    needs: 'bid',
    steps: [
      {
        at: 'bid',
        title: 'Press to bid',
        text: 'The button shows your next bid. Every bid starts the clock again; when it runs out, the highest bid wins.',
      },
      {
        at: 'coach',
        title: 'Ask the coach',
        text: 'It shows where he would bat, whether you still need him, and the price to stop at.',
      },
      {
        at: 'squads',
        title: 'Watch every purse',
        text: 'Who has money left, and whom they bought. Press a team to open it.',
      },
      {
        at: 'skip',
        title: 'In a hurry?',
        text: 'You made this league, so you can skip a player, a set, or go straight to the tournament.',
      },
    ],
  },
  {
    id: 'TRADES',
    steps: [
      {
        at: 'offer',
        title: 'Swap players',
        text: 'Choose a team, then who you give and who you want. Computer teams answer at once.',
      },
      {
        at: 'start-season',
        title: 'Then start the season',
        text: 'When everyone has finished trading, press here.',
      },
    ],
  },
  {
    id: 'SEASON',
    steps: [
      {
        at: 'start-matches',
        title: 'Start the matches',
        text: 'Each matchday begins with 3 minutes to pick your team.',
      },
      {
        at: 'tabs',
        title: 'The whole season is here',
        text: 'Results, table, stats, predictions and chat. A dot means something is new.',
      },
    ],
  },
  {
    id: 'LINEUP',
    live: true,
    steps: [
      {
        at: 'suggest',
        title: 'Pick your eleven',
        text: 'Let the computer suggest a team, or choose one yourself below.',
      },
      {
        at: 'save',
        title: 'Save it',
        text: 'Your lineup counts only once it is saved, before the time runs out.',
      },
    ],
  },
  {
    id: 'READY',
    live: true,
    steps: [
      {
        at: 'play',
        title: 'Play it yourself',
        text: 'Choose a number for every ball, or press Simulate quickly to see the result at once.',
      },
    ],
  },
  {
    id: 'MATCH',
    live: true,
    needs: 'picks',
    steps: [
      {
        at: 'picks',
        title: 'Pick a number',
        text: 'Batting, you score it, unless the bowler picked the same: then you are out. Bowling, try to guess the batter’s number.',
      },
      {
        at: 'my-team',
        title: 'Change your team',
        text: 'Choose who bats next, and bring on an Impact Player once a match.',
      },
    ],
  },
];

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
const GAP = 14;
const EDGE = 12;
const overlap = (a: Box, b: Box) =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

/**
 * Where the tour's box goes: below what it is about, else above, right or left of it, wherever it fits on
 * the screen and covers neither that nor `keep` (the Bid button). A thing as big as the screen: over a
 * corner of it, still off `keep`. `rather`: not over these either, if there is a way (the player on the
 * block and his price).
 */
export function place(
  at: Box,
  size: { width: number; height: number },
  view: { width: number; height: number },
  keep: readonly Box[] = [],
  rather: readonly Box[] = [],
): { left: number; top: number } {
  const clampX = (x: number) => Math.max(EDGE, Math.min(x, view.width - size.width - EDGE));
  const clampY = (y: number) => Math.max(EDGE, Math.min(y, view.height - size.height - EDGE));
  const x = clampX(at.left + at.width / 2 - size.width / 2);
  const y = clampY(at.top + at.height / 2 - size.height / 2);
  const right = view.width - size.width - EDGE;
  const bottom = view.height - size.height - EDGE;
  const beside = [
    { left: x, top: at.top + at.height + GAP },
    { left: x, top: at.top - size.height - GAP },
    { left: at.left + at.width + GAP, top: y },
    { left: at.left - size.width - GAP, top: y },
  ].filter((p) => p.left >= EDGE && p.left <= right && p.top >= EDGE && p.top <= bottom);
  const over = [
    { left: x, top: bottom },
    // Just above the bar at the bottom of a phone.
    ...keep
      .map((k) => ({ left: x, top: k.top - size.height - GAP }))
      .filter((p) => p.top >= EDGE && p.top <= bottom),
    { left: x, top: EDGE },
    { left: right, top: bottom },
    { left: EDGE, top: bottom },
    { left: right, top: EDGE },
    { left: EDGE, top: EDGE },
  ];
  const clear = (p: { left: number; top: number }, boxes: readonly Box[]) =>
    boxes.every((b) => !overlap({ ...p, ...size }, b));
  return (
    beside.find((p) => clear(p, [at, ...keep, ...rather])) ??
    over.find((p) => clear(p, [...keep, ...rather])) ??
    beside.find((p) => clear(p, [at, ...keep])) ??
    over.find((p) => clear(p, keep)) ?? { left: x, top: clampY(bottom) }
  );
}

const KEY = 'guide';
export const GUIDE_EVENT = 'arena:guide';
/** The screens already shown; null: no tour (an account from before, or skipped). */
type Seen = string[] | null;
// Storage may be unavailable (private mode): then it is remembered until a reload.
let memory: Seen = null;

export function guideSeen(): Seen {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    return Array.isArray(x) ? x.map(String) : null;
  } catch {
    return memory;
  }
}
function save(seen: Seen) {
  memory = seen;
  try {
    if (seen) localStorage.setItem(KEY, JSON.stringify(seen));
    else localStorage.removeItem(KEY);
  } catch {}
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(GUIDE_EVENT));
}
/** Somebody has just signed up, or asks to be shown around (again). */
export const startGuide = () => save([]);
export const stopGuide = () => save(null);
/** One screen's part is done; after the last one the tour is over. */
export function screenSeen(id: string) {
  const seen = guideSeen();
  if (!seen) return;
  const next = [...new Set([...seen, id])];
  save(SCREENS.every((s) => next.includes(s.id)) ? null : next);
}

/** The part to show: the first not seen that this page has. */
export const screenFor = (seen: Seen, onPage: (at: string) => boolean): GuideScreen | null =>
  seen
    ? (SCREENS.find(
        (s) =>
          !seen.includes(s.id) && (s.needs ? onPage(s.needs) : s.steps.some((x) => onPage(x.at))),
      ) ?? null)
    : null;
