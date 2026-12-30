// The AI squad coach (docs/adr/0078): Gemini's view of the player on the block for each owner, asked once
// a lot for everyone together. Advice only: the auction's own rules decide every bid. Each owner gets his
// own team's advice and nobody else's.
import { type AuctionEngine, roomRecord } from '@arena/auction';
import type { AuctionAdvice, Role } from '@arena/contracts';
import { auctionSettings, memberFranchise } from '@arena/league';
import { maxBid, type PositionNeed, positionOf } from '@arena/rules';
import { z } from 'zod';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { LotRecord } from './auction-players';
import { askGemini, type GeminiAnswer } from './gemini';
import { Memo } from './memo';

type BotState = NonNullable<Awaited<ReturnType<AuctionEngine['botState']>>>;
type Advice = NonNullable<AuctionAdvice['advice']>;
const ROLES: readonly Role[] = ['BAT', 'WK', 'AR', 'PACE', 'SPIN'];
const byRole = (roles: readonly Role[]) =>
  Object.fromEntries(ROLES.map((r) => [r, roles.filter((x) => x === r).length]));

/** The owners who could still buy him: a place, an overseas place, and the base price to pay. */
export function buyers(s: BotState) {
  const player = s.lot.player;
  return s.franchises.flatMap((f) => {
    if (f.isBot) return [];
    const squad = f.players.flatMap((id) => s.players.get(id) ?? []);
    const overseas = squad.filter((p) => p.isOverseas).length;
    const most = maxBid({ purse: f.purse, squadSize: f.players.length });
    if (f.players.length >= 25 || (player.isOverseas && overseas >= 8) || most < player.basePrice)
      return [];
    return [{ franchiseId: f.franchiseId, purse: f.purse, squad, overseas, most }];
  });
}
type Buyer = ReturnType<typeof buyers>[number];

/** Everything the AI is told. No names: not the player's, so that it cannot use real records, nor a person's. */
export function adviceFacts(
  s: BotState,
  teams: readonly Buyer[],
  lots: readonly Pick<LotRecord, 'playerId' | 'status' | 'price' | 'lotId'>[],
  record: { matches: number; runs: number; wickets: number } | null,
) {
  const p = s.lot.player;
  const like = lots.flatMap((l) => {
    const x = s.players.get(l.playerId);
    return l.status === 'SOLD' && l.price !== null && x?.role === p.role
      ? [{ price: l.price, base: x.basePrice }]
      : [];
  });
  const same = like.filter((x) => x.base === p.basePrice);
  const mean = (xs: { price: number }[]) =>
    xs.length ? Math.round(xs.reduce((t, x) => t + x.price, 0) / xs.length) : null;
  return {
    player: {
      role: p.role,
      overseas: p.isOverseas,
      capped: p.isCapped,
      basePriceLakh: p.basePrice,
      recordInThisLeague: record,
    },
    market: {
      averageBasePriceLakh: s.poolAverageBase,
      soldOfHisRole: like.length,
      averagePriceOfHisRoleLakh: mean(like),
      averagePriceOfHisRoleAndBasePriceLakh: mean(same),
      stillToComeByRole: byRole(
        lots
          .filter((l) => l.status === 'PENDING' && l.lotId !== s.lot.lotId)
          .flatMap((l) => s.players.get(l.playerId)?.role ?? []),
      ),
    },
    teams: teams.map((t) => ({
      team: t.franchiseId,
      purseLakh: t.purse,
      mostHeMayBidLakh: t.most,
      players: t.squad.length,
      stillNeededForTheMinimumOf18: Math.max(0, 18 - t.squad.length),
      overseasPlacesLeft: 8 - t.overseas,
      squadByRole: byRole(t.squad.map((x) => x.role)),
      hisPosition: positionFacts(
        positionOf(
          p.role,
          t.squad.map((x) => x.role),
        ),
      ),
    })),
  };
}

const POSITION = {
  TOP: 'top order',
  KEEPER: 'keeper',
  MIDDLE: 'middle order',
  BOWLERS: 'bowlers',
} as const;
/** Where he would play in that side, by role only. */
const positionFacts = (p: PositionNeed) => ({
  position: POSITION[p.key],
  placesInTheEleven: p.places,
  playersTheyHaveForIt: p.have,
  state: { OPEN: 'open', COVER: 'filled, a reserve is useful', FULL: 'filled, with a reserve' }[
    p.state
  ],
});

const prompt = (facts: ReturnType<typeof adviceFacts>) =>
  [
    'You advise team owners in a fantasy Twenty20 cricket auction game. A player is on the block.',
    'Rules: a squad has 18 to 25 players, at most 8 overseas; a team plays 11, at most 4 overseas, and needs a keeper (WK) and at least 5 who bowl (PACE, SPIN or AR). Money left over is worth nothing. 100 lakh is 1 crore.',
    'For each team decide: call BUY (he fills a real need or is a strong pick), MAYBE (only at a good price) or SKIP; stopLakh: the highest price in lakh worth paying, a whole number, at most mostHeMayBidLakh, leaving enough for the players still needed; reason: one plain sentence of at most 18 words to the owner ("you"), saying which position he would play for them and whether it is open or already filled, then why to buy or leave him. Advise SKIP or MAYBE when his position is filled.',
    'Use only the facts below. Never mention real-life matches, statistics or reputation. Write no digits in the reason.',
    'Answer with JSON only: {"advice":[{"team":1,"call":"BUY","stopLakh":450,"reason":"..."}]}, one entry for each team.',
    JSON.stringify(facts),
  ].join('\n');

const Answer = z.object({
  advice: z.array(
    z.object({
      team: z.number().int(),
      call: z.enum(['BUY', 'MAYBE', 'SKIP']),
      stopLakh: z.number().nullish(),
      reason: z.string().nullish(),
    }),
  ),
});

/** The AI's answer, held to the rules: nothing over what the owner may bid, no made-up figures. */
export function readAdvice(
  text: string,
  teams: readonly Pick<Buyer, 'franchiseId' | 'most'>[],
  basePrice: number,
): Map<number, Advice> {
  const out = new Map<number, Advice>();
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return out;
  }
  const answer = Answer.safeParse(raw);
  for (const a of answer.success ? answer.data.advice : []) {
    const team = teams.find((t) => t.franchiseId === a.team);
    if (!team || (a.call !== 'SKIP' && a.stopLakh == null)) continue;
    const stop = Math.floor(Math.min(a.stopLakh ?? 0, team.most) / 5) * 5;
    const said = a.reason?.replace(/\s+/g, ' ').trim() ?? '';
    // Figures it was told not to give may be invented; the rest of the advice stands.
    const reason = said && said.length <= 200 && !/\d|https?:/i.test(said) ? said : null;
    out.set(
      a.team,
      a.call === 'SKIP' || stop < basePrice
        ? { call: 'SKIP', stopAt: null, reason: a.call === 'SKIP' ? reason : null }
        : { call: a.call, stopAt: stop, reason },
    );
  }
  return out;
}

type Lot = {
  teams: Map<number, Advice>;
  why: Exclude<GeminiAnswer, { text: string }>['why'] | null;
};
/** One question a lot, whoever asks first; the answer is kept while the lot can matter. */
const asked = new Memo<Lot>(30 * 60_000, 500);

export async function auctionAdvice(
  db: Db,
  engine: AuctionEngine,
  leagueId: string,
  userId: string,
): Promise<AuctionAdvice> {
  const me = await memberFranchise(db, leagueId, userId);
  if (me === null) throw new HttpError('NOT_A_MEMBER');
  const s = await engine.botState(leagueId);
  if (!s || s.lot.rtm) return { lotId: null, advice: null, why: null };
  const { lotId, player } = s.lot;
  const lot = await asked.get(lotId, async (): Promise<Lot> => {
    const teams = buyers(s);
    if (!teams.length) return { teams: new Map(), why: null };
    if (!process.env.GEMINI_API_KEY?.trim()) return { teams: new Map(), why: 'OFF' };
    const [settings, live] = await Promise.all([
      auctionSettings(db, leagueId),
      engine.snapshot(leagueId),
    ]);
    const lots = settings ? ((await roomRecord(db, settings.seasonId))?.lots ?? []) : [];
    const career = live?.lot?.lotId === lotId ? live.lot.arenaRecord?.career : null;
    const answer = await askGemini(
      prompt(
        adviceFacts(
          s,
          teams,
          lots,
          career ? { matches: career.matches, runs: career.runs, wickets: career.wickets } : null,
        ),
      ),
      { json: true, maxTokens: 1500, timeoutMs: 6000 },
    );
    if (!('text' in answer)) return { teams: new Map(), why: answer.why };
    const read = readAdvice(answer.text, teams, player.basePrice);
    return { teams: read, why: read.size ? null : 'FAILED' };
  });
  const advice = lot.teams.get(me) ?? null;
  return { lotId, advice, why: advice ? null : (lot.why ?? null) };
}
