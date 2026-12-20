// Two whole seasons in the browser (P1-12, then P2-08 "done when": the README's season-2
// acceptance checks pass). Season 1: a complete mega auction played with the keyboard only by
// Kavya, with Arjun (a second owner who never bids, so the fill completes his squad) and eight
// bots, over the whole real pool on the development fast clock (DEV_AUCTION_TIMER_MS and friends;
// DEV_RTM_TIMER_MS gives each right-to-match step 3 s). Then: season 2 starts from season 1
// squads; the retention cap of 5 holds; kept prices come off the purse; RTM cards are 5 minus
// those kept; in the season 2 mini auction Arjun matches Kavya's winning bid on a player he
// released (Kavya makes no final raise); the season finishes with legal squads and no player on
// two teams. Throwaway example.test accounts.
import { expect, type Page, test } from '@playwright/test';
import { codes, createLeague, joinLeague, signUp } from '../test/e2e-steps';

type SquadPlayer = {
  playerId: number;
  name: string;
  isOverseas: boolean;
  price: number;
  source: string;
};
type Squads = { seasonNo: number; franchises: { franchiseId: number; players: SquadPlayer[] }[] };
const api = async <T>(p: Page, path: string): Promise<T> =>
  p.evaluate(async (u) => (await fetch(u)).json(), path) as Promise<T>;
/** ₹12.5 Cr or ₹75 L as lakh. */
const lakhOf = (text: string) => {
  const m = /₹(\d+(?:\.\d+)?) (L|Cr)/.exec(text);
  return m ? Math.round(Number(m[1]) * (m[2] === 'Cr' ? 100 : 1)) : Number.NaN;
};

test('two seasons: a keyboard-only mega auction, then retention, RTM and a mini auction', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one complete auction is enough');
  test.setTimeout(20 * 60_000);
  const run = Date.now().toString(36);
  await signUp(page, `bidder.${run}@example.test`, 'Kavya');
  const roomCode = await createLeague(
    page,
    `Keyboard League ${run}`,
    'keyboard password',
    'Rajasthan Royals',
  );
  const leagueUrl = page.url();
  const leagueId = new URL(leagueUrl).pathname.split('/')[2] as string;
  // Arjun joins and sits in the room; he never bids.
  const arjun = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  await signUp(arjun, `arjun.${run}@example.test`, 'Arjun');
  await joinLeague(arjun, roomCode, 'keyboard password', 'Chennai Super Kings');
  await expect(arjun.getByRole('heading', { name: `Keyboard League ${run}` })).toBeVisible();
  const arjunId = (
    await api<{ franchises: { franchiseId: number; isYou: boolean }[] }>(
      arjun,
      `/api/leagues/${leagueId}`,
    )
  ).franchises.find((f) => f.isYou)?.franchiseId as number;
  expect(arjunId).toBeGreaterThan(0);
  await arjun.goto(`${leagueUrl}/room`);
  await expect(arjun.getByTestId('room-status')).toHaveText('Live');
  await page.goto(`${leagueUrl}/room`);
  await expect(page.getByTestId('room-status')).toHaveText('Live');

  // Keyboard only from here: Tab to the start button, Enter.
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (
      (await page.evaluate(() => document.activeElement?.textContent ?? '')).includes(
        'Start the auction',
      )
    )
      break;
  }
  expect(await page.evaluate(() => document.activeElement?.textContent ?? '')).toContain(
    'Start the auction',
  );
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });
  // P5-02: season 1 has no Arena matches yet.
  await expect(page.getByTestId('arena-record')).toContainText('No Arena matches yet');

  // B bids. Kavya goes for every fourth player while the price is at most ₹1 Cr.
  let lots = 0;
  let presses = 0;
  let lastPlayer = '';
  const deadline = Date.now() + 8 * 60_000;
  while (Date.now() < deadline) {
    const feed = (await page.getByTestId('room-feed').textContent()) ?? '';
    if (feed.includes('The season moved to: League stage')) break;
    const player = await page
      .getByTestId('lot-player')
      .textContent({ timeout: 50 })
      .catch(() => null);
    if (player && player !== lastPlayer) {
      lastPlayer = player;
      lots++;
    }
    const button = page.getByTestId('bid-button');
    if (player && lots % 4 === 0 && (await button.isEnabled({ timeout: 50 }).catch(() => false))) {
      const label = (await button.textContent()) ?? '';
      const amount = /₹(\d+(?:\.\d+)?) (L|Cr)/.exec(label);
      const lakh = amount ? Number(amount[1]) * (amount[2] === 'Cr' ? 100 : 1) : Infinity;
      if (lakh <= 100) {
        await page.keyboard.press('b');
        presses++;
      }
    }
    await page.waitForTimeout(20);
  }

  await expect(page.getByTestId('room-feed')).toContainText('The season moved to: League stage', {
    timeout: 60_000,
  });
  expect(lots).toBeGreaterThan(250); // the whole pool came up (feed lines are capped; lots are counted)
  expect(presses).toBeGreaterThan(0);

  // Kavya's squad is legal; some players are hers by her own (keyboard) bids.
  const squads = await page.evaluate(async (url) => {
    const id = new URL(url).pathname.split('/')[2];
    return (await fetch(`/api/leagues/${id}/squads`)).json();
  }, leagueUrl);
  const mine = squads.franchises.find((f: { franchiseId: number }) => f.franchiseId === 8);
  expect(mine.players.length).toBeGreaterThanOrEqual(18);
  expect(
    mine.players.some(
      (p: { source: string }) => p.source === 'AUCTION' || p.source === 'ACCELERATED',
    ),
  ).toBe(true);
  for (const f of squads.franchises) expect(f.players.length).toBeGreaterThanOrEqual(18);
  await expect(page.getByTestId('purse-8')).not.toHaveText('₹120 Cr');

  // P4-03: Kavya starts the matches. On her first matchday she picks her own XI, substitutes,
  // captain and keeper in the lineup screen and presses Ready; Arjun stays away, so the AI covers
  // him (DEV_LINEUP_MS and DEV_READY_MS shorten the steps).
  const seasonOne = (await api<{ seasonId: string }>(page, `/api/leagues/${leagueId}`)).seasonId;
  await page.getByRole('button', { name: 'Start the matches' }).click();
  await expect(page.getByTestId('lineup')).toBeVisible({ timeout: 90_000 });
  type Mv = {
    matchday: number;
    me: { franchiseId: number; squad: { playerId: number; name: string; isOverseas: boolean }[] };
    results: {
      matchday: number;
      home: number;
      away: number;
      homeLineup: string;
      awayLineup: string;
      homeCovered: boolean;
      awayCovered: boolean;
    }[];
  };
  const before = await api<Mv>(page, `/api/seasons/${seasonOne}/matches`);
  const pool = before.me.squad;
  // Up to 4 overseas players, then domestic players to make 11 (her squad's mix depends on her bids).
  const overseasXi = pool.filter((p) => p.isOverseas).slice(0, 4);
  const xi = [...overseasXi, ...pool.filter((p) => !p.isOverseas).slice(0, 11 - overseasXi.length)];
  const subs = pool.filter((p) => !xi.includes(p)).slice(0, 5);
  const lineup = page.getByTestId('lineup');
  for (const p of xi) await lineup.getByLabel(`${p.name}: place`).selectOption('XI');
  for (const p of subs) await lineup.getByLabel(`${p.name}: place`).selectOption('SUB');
  await lineup.getByRole('radio').nth(0).check(); // captain: the first batter
  await lineup.getByRole('radio').nth(3).check(); // keeper: the second batter
  await lineup.getByRole('button', { name: 'Save lineup' }).click();
  // P4-05: she plays her match over by over: attacking in the first over she bats, or choosing
  // the bowler of her first over in the field; then she lets the AI make the calls.
  await page.getByRole('button', { name: 'Play over by over' }).click({ timeout: 60_000 });
  const calls = page.getByTestId('calls');
  await expect(calls).toBeVisible({ timeout: 60_000 });
  if (await calls.getByLabel('Bowler').count())
    await calls.getByLabel('Bowler').selectOption({ index: 2 });
  else await calls.getByLabel('Attack').check();
  await calls.getByRole('button', { name: 'Confirm over' }).click();
  await expect(
    page.getByText('Calls made. Waiting for the over…').or(page.getByTestId('live-window')),
  ).toBeVisible();
  await expect(page.getByTestId('live-window')).toContainText('over 2 of 20', { timeout: 15_000 });
  const kavyaMatch = (v: Mv) =>
    v.results.find((r) => r.matchday === before.matchday && (r.home === 8 || r.away === 8));
  await expect
    .poll(
      async () => Boolean(kavyaMatch(await api<Mv>(page, `/api/seasons/${seasonOne}/matches`))),
      {
        timeout: 150_000,
      },
    )
    .toBe(true);
  const played = kavyaMatch(
    await api<Mv>(page, `/api/seasons/${seasonOne}/matches`),
  ) as Mv['results'][number];
  const kavyaSide = played.home === 8 ? 'home' : 'away';
  expect(played[`${kavyaSide}Lineup`]).toBe('OWNER');
  expect(played[`${kavyaSide}Covered`]).toBe(false);
  await expect(page.getByTestId('results')).toContainText(`Matchday ${before.matchday}`);
  // P4-04: the table and the cap races are up as soon as matches are played.
  await expect(page.getByTestId('season-table')).toContainText('Rajasthan Royals');
  await expect(page.getByTestId('orange-cap')).toContainText('runs off');
  // Arjun was away for every match of his so far: the AI picked and played his side.
  const sofar = await api<Mv>(page, `/api/seasons/${seasonOne}/matches`);
  for (const r of sofar.results.filter((x) => x.home === arjunId || x.away === arjunId)) {
    const side = r.home === arjunId ? 'home' : 'away';
    expect([r[`${side}Lineup`], r[`${side}Covered`]]).toEqual(['AI', true]);
  }

  // P4-07: the creator simulates the rest of season 1 (champion and awards written, the season
  // archived), then starts season 2 from these squads.
  await page.getByRole('button', { name: 'Simulate the rest…' }).click();
  await page.getByRole('button', { name: 'Simulate the rest of season 1' }).click();
  await expect(page.getByRole('heading', { name: 'Season 1 is over' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId('champion')).toBeVisible();
  // P4-08: the history shows the trophy cabinet, the season's matches and a scorecard with its
  // ball-by-ball (read from the season's archive file).
  const hist = await page.context().newPage();
  await hist.goto(`${leagueUrl}/history?season=1`);
  await expect(hist.getByTestId('trophy-cabinet')).toContainText('Champion');
  await hist.getByTestId('history-matches').getByRole('button').first().click();
  await expect(hist.getByTestId('scorecard')).toContainText('Extras');
  await hist.getByText('Ball by ball').first().click();
  await expect(hist.getByTestId('ball-by-ball').first()).toContainText('Over 1');
  await hist.close();
  await page.getByRole('button', { name: 'Start season 2' }).click();
  await expect(page.getByRole('heading', { name: 'Season 2: retention' })).toBeVisible();
  await expect(page.getByTestId('room-feed')).toContainText('The season moved to: Retention');
  for (let f = 1; f <= 10; f++) await expect(page.getByTestId(`purse-${f}`)).toHaveText('₹125 Cr');
  const after = await page.evaluate(async (url) => {
    const id = new URL(url).pathname.split('/')[2];
    return (await fetch(`/api/leagues/${id}/squads`)).json();
  }, leagueUrl);
  expect(after.seasonNo).toBe(2);
  expect(
    after.franchises.find((f: { franchiseId: number }) => f.franchiseId === 8).players,
  ).toHaveLength(mine.players.length);

  // P2-03 / P2-08: the retention cap of 5 holds; Kavya keeps three, Arjun two.
  const squadList = page.getByTestId('retention-squad');
  for (let i = 0; i < 6; i++) await squadList.getByRole('checkbox').nth(i).check();
  await expect(page.getByTestId('retention-summary')).toContainText('Keeping 6 of 5');
  await expect(
    page.getByRole('alert').filter({ hasText: 'more players than you may keep' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep these 6' })).toBeDisabled();
  for (let i = 3; i < 6; i++) await squadList.getByRole('checkbox').nth(i).uncheck();
  await expect(page.getByTestId('retention-summary')).toContainText('Keeping 3 of 5');
  await page.getByRole('button', { name: 'Keep these 3' }).click();
  await expect(page.getByTestId('retention-saved')).toBeVisible();
  const arjunList = arjun.getByTestId('retention-squad');
  for (let i = 0; i < 2; i++) await arjunList.getByRole('checkbox').nth(i).check();
  await arjun.getByRole('button', { name: 'Keep these 2' }).click();
  // Both owners have submitted: the window closes and everyone's picks are revealed together.
  await expect(page.getByTestId('retention-revealed')).toContainText('Rajasthan Royals');
  await expect(arjun.getByTestId('retention-revealed')).toContainText('Chennai Super Kings');
  const kept = await page.evaluate(async (url) => {
    const id = new URL(url).pathname.split('/')[2];
    return (await fetch(`/api/leagues/${id}/squads`)).json();
  }, leagueUrl);
  const rr = kept.franchises.find((f: { franchiseId: number }) => f.franchiseId === 8);
  expect(rr.players).toHaveLength(3);
  expect(rr.players.every((p: { source: string }) => p.source === 'RETAINED')).toBe(true);
  // Kept prices come off the season 2 purse (₹125 Cr).
  const keptCost = rr.players.reduce((t: number, p: SquadPlayer) => t + p.price, 0);
  await expect
    .poll(async () => lakhOf((await page.getByTestId('purse-8').textContent()) ?? ''))
    .toBe(12500 - keptCost);
  const csk = (kept as Squads).franchises.find((f) => f.franchiseId === arjunId);
  expect(csk?.players).toHaveLength(2);
  // Arjun's released players: his season 1 squad less the two he kept.
  const arjunKept = new Set(csk?.players.map((p) => p.playerId));
  const arjunSeason1 = (after as Squads).franchises.find((f) => f.franchiseId === arjunId);
  const released = new Set(
    (arjunSeason1?.players ?? []).filter((p) => !arjunKept.has(p.playerId)).map((p) => p.name),
  );
  expect(released.size).toBeGreaterThanOrEqual(16);

  // P2-05: the creator starts the season 2 auction; its pool never offers a kept player.
  await page.getByRole('button', { name: 'Start the season 2 auction' }).click();
  await expect(page.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });
  const keptNames = rr.players.map((p: { name: string }) => p.name);
  expect(keptNames).not.toContain(await page.getByTestId('lot-player').textContent());
  // P5-02: the lot shows the Arena record panel (a released player who played season 1 has
  // "This league" and "By season" tabs; one who did not shows "No Arena matches yet").
  await expect(page.getByTestId('arena-record')).toContainText(/By season|No Arena matches yet/);
  // RTM cards: 5 minus the players kept.
  await expect(page.getByTestId('rtm-cards-8')).toHaveText(/2 right-to-match cards/);
  await expect(page.getByTestId(`rtm-cards-${arjunId}`)).toHaveText(/3 right-to-match cards/);

  // P2-04 / P2-08: Kavya bids for players Arjun released. Arjun uses a card only to match Kavya,
  // once, and passes every other offer; Kavya makes no final raise and passes her own offers.
  let arjunUsed = 0;
  let done = false;
  const arjunWatch = (async () => {
    while (!done) {
      const box = arjun.getByTestId('rtm-box');
      if (await box.isVisible().catch(() => false)) {
        const text =
          (await arjun
            .getByTestId('rtm-text')
            .textContent({ timeout: 200 })
            .catch(() => '')) ?? '';
        const use = arjun.getByTestId('rtm-use');
        if (await use.isVisible().catch(() => false)) {
          // Short timeouts: the box can close between two looks (the offer timed out).
          const label = (await use.textContent({ timeout: 200 }).catch(() => '')) ?? '';
          if (arjunUsed === 0 && label.startsWith('Use RTM') && text.includes('Rajasthan Royals')) {
            await use.click({ timeout: 500 }).catch(() => {});
            arjunUsed++;
          } else
            await arjun
              .getByTestId('rtm-pass')
              .click({ timeout: 500 })
              .catch(() => {});
        }
      }
      await arjun.waitForTimeout(25);
    }
  })();
  let targeted = 0;
  const until = Date.now() + 8 * 60_000;
  let phase = '';
  while (Date.now() < until) {
    const noRaise = page.getByTestId('rtm-no-raise');
    if (await noRaise.isVisible().catch(() => false)) await noRaise.click().catch(() => {});
    const pass = page.getByTestId('rtm-pass');
    if (await pass.isVisible().catch(() => false)) await pass.click().catch(() => {});
    const player = await page
      .getByTestId('lot-player')
      .textContent({ timeout: 50 })
      .catch(() => null);
    const button = page.getByTestId('bid-button');
    if (
      player &&
      arjunUsed === 0 &&
      released.has(player) &&
      (await button.isEnabled({ timeout: 50 }).catch(() => false)) &&
      lakhOf((await button.textContent()) ?? '') <= 200
    ) {
      await page.keyboard.press('b');
      targeted++;
    }
    phase = (await api<{ seasonNo: number; phase: string }>(page, `/api/leagues/${leagueId}`))
      .phase;
    if (phase === 'LEAGUE_STAGE') break;
    await page.waitForTimeout(20);
  }
  done = true;
  await arjunWatch;
  expect(phase).toBe('LEAGUE_STAGE');
  expect(targeted).toBeGreaterThan(0);
  expect(arjunUsed).toBe(1);

  // The season-2 checks on the final squads.
  const final = await api<Squads>(page, `/api/leagues/${leagueId}/squads`);
  expect(final.seasonNo).toBe(2);
  const owner = new Map<number, number>();
  for (const f of final.franchises) {
    expect(f.players.length).toBeGreaterThanOrEqual(18);
    expect(f.players.length).toBeLessThanOrEqual(25);
    expect(f.players.filter((p) => p.isOverseas).length).toBeLessThanOrEqual(8);
    for (const p of f.players) {
      expect(owner.has(p.playerId), `player ${p.playerId} on two teams`).toBe(false);
      owner.set(p.playerId, f.franchiseId);
    }
  }
  const kavya2 = final.franchises.find((f) => f.franchiseId === 8);
  for (const p of rr.players as SquadPlayer[])
    expect(kavya2?.players.find((x) => x.playerId === p.playerId)?.source).toBe('RETAINED');
  const arjun2 = final.franchises.find((f) => f.franchiseId === arjunId);
  const rtm = arjun2?.players.filter((p) => p.source === 'RTM') ?? [];
  expect(rtm).toHaveLength(1);
  expect(released.has(rtm[0]?.name ?? '')).toBe(true);
  for (let f = 1; f <= 10; f++)
    expect(
      lakhOf((await page.getByTestId(`purse-${f}`).textContent()) ?? ''),
    ).toBeGreaterThanOrEqual(0);

  // P3-02: the league's history shows both seasons: retentions, squads, and who bought whom.
  await page.goto(`${leagueUrl}/history`);
  await expect(page.getByTestId('season-history')).toContainText('Season 2: mini auction');
  await expect(page.getByTestId('history-retentions')).toContainText('Rajasthan Royals');
  await expect(page.getByTestId('history-retentions')).toContainText('kept 3');
  await page.getByLabel('Show').selectOption('RTM');
  const rtmRows = page.getByTestId('history-lots').locator('tbody tr');
  await expect(rtmRows).toHaveCount(1);
  await expect(rtmRows).toContainText(rtm[0]?.name ?? '');
  await expect(rtmRows).toContainText('Chennai Super Kings (right to match)');
  // P5-03: his name opens his career page: season 2 with Chennai, by right to match.
  await rtmRows.getByRole('link', { name: rtm[0]?.name ?? '' }).click();
  await expect(page.getByTestId('career')).toContainText(rtm[0]?.name ?? '');
  await expect(page.getByTestId('career-seasons')).toContainText('Right to match');
  await expect(page.getByTestId('career-seasons')).toContainText('Chennai Super Kings');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByTestId('history-lots')).toBeVisible();
  // The players list: everyone who played season 1's matches, each opening his career.
  await page.getByRole('button', { name: 'Players' }).click();
  const listed = page.getByTestId('history-players').locator('tbody tr');
  await expect(listed.first()).toBeVisible();
  const first = (await listed.first().getByRole('link').textContent()) ?? '';
  await listed.first().getByRole('link').click();
  await expect(page.getByTestId('career')).toContainText(first);
  await expect(page.getByTestId('career')).not.toContainText('No Arena matches yet');
  await page.getByRole('button', { name: 'Season 2 · mini' }).click();
  await page.getByRole('button', { name: 'Season 1 · mega' }).click();
  await expect(page.getByTestId('season-history')).toContainText('Season 1: mega auction');
  await expect(page.getByTestId('history-retentions')).toHaveCount(0);
});
