// P1-12 "done when": a full auction can be played with the keyboard only, and Playwright covers a
// complete auction. One person and nine bots play the whole real pool (main sets, the accelerated
// round, the fill) on the development fast clock (DEV_AUCTION_TIMER_MS and friends); inside the
// room the test uses only the keyboard.
import { expect, test } from '@playwright/test';
import { codes, createLeague, signUp } from '../test/e2e-steps';

test('a complete auction, played with the keyboard only', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one complete auction is enough');
  test.setTimeout(9 * 60_000);
  const run = Date.now().toString(36);
  await signUp(page, `bidder.${run}@example.test`, 'Kavya');
  await createLeague(page, `Keyboard League ${run}`, 'keyboard password', 'Rajasthan Royals');
  const leagueUrl = page.url();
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

  // P2-01: end season 1 without matches (until Phase 4) and start season 2 from these squads.
  await page.getByRole('button', { name: 'End season 1 without matches…' }).click();
  await page.getByRole('button', { name: 'End season 1', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Season 1 is over' })).toBeVisible();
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

  // P2-03: keep three players. Kavya is the only human, so the window closes at once.
  const squadList = page.getByTestId('retention-squad');
  for (let i = 0; i < 3; i++) await squadList.getByRole('checkbox').nth(i).check();
  await expect(page.getByTestId('retention-summary')).toContainText('Keeping 3 of 5');
  await page.getByRole('button', { name: 'Keep these 3' }).click();
  await expect(page.getByTestId('retention-revealed')).toContainText('Rajasthan Royals');
  const kept = await page.evaluate(async (url) => {
    const id = new URL(url).pathname.split('/')[2];
    return (await fetch(`/api/leagues/${id}/squads`)).json();
  }, leagueUrl);
  const rr = kept.franchises.find((f: { franchiseId: number }) => f.franchiseId === 8);
  expect(rr.players).toHaveLength(3);
  expect(rr.players.every((p: { source: string }) => p.source === 'RETAINED')).toBe(true);
  await expect(page.getByTestId('purse-8')).not.toHaveText('₹125 Cr');

  // P2-05: the creator starts the season 2 auction; its pool never offers a kept player.
  await page.getByRole('button', { name: 'Start the season 2 auction' }).click();
  await expect(page.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });
  const keptNames = rr.players.map((p: { name: string }) => p.name);
  expect(keptNames).not.toContain(await page.getByTestId('lot-player').textContent());
});
