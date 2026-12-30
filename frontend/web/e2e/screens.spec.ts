// The auction room, trades, leaders and retention on a phone and a laptop (docs/adr/0076): each is
// audited and pictures are kept. One owner, a whole season simulated. Needs DEV_AUCTION_GAP_MS of 200.
// Throwaway example.test account.
import { expect, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, openTab, signUp } from '../test/e2e-steps';

test('the auction, trades, leaders and retention screens', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(400_000);
  const before = findings.length;
  const run = Date.now().toString(36);
  const both = async (what: string) => {
    for (const [size, width, height] of [
      ['phone', 375, 740],
      ['wide', 1200, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(300);
      await page.screenshot({ path: info.outputPath(`${what}-${size}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
  };
  await signUp(page, `screens.${run}@example.test`, 'Asha');
  await page.getByLabel('League name').fill(`Screens ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('screens password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/room`);
  // The AI's place taken (no key here): the server's reply with advice put in.
  await page.route('**/auction/advice', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({
      response: res,
      json: body.lotId
        ? {
            ...body,
            advice: {
              call: 'BUY',
              stopAt: 650,
              reason: 'You have no batters yet, and few good ones are still to come.',
            },
            why: null,
          }
        : body,
    });
  });
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await expect(page.getByTestId('room-feed')).toContainText(' bids ', { timeout: 20_000 });
  const coach = page.getByTestId('coach');
  await expect(coach).toContainText('You have no batters yet');
  await expect(coach).toContainText('Google Gemini');
  await expect(coach.getByTestId('position')).toContainText('still open');
  await expect(coach.getByRole('listitem')).toHaveCount(4);
  await coach.screenshot({ path: info.outputPath('coach.png') });
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await both('auction');
  await audit(page, 'screens: the auction, paused');
  await page.getByRole('button', { name: 'Resume' }).click();
  // Shortlist a player, then only the shortlist.
  const list = page.getByTestId('players-list');
  await list
    .getByRole('button', { name: /^Shortlist / })
    .nth(4)
    .click();
  await list.getByRole('button', { name: 'Shortlisted' }).click();
  await expect(list.getByTestId('players-upcoming').getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  const trades = page.getByTestId('trades');
  await expect(trades).toBeVisible({ timeout: 40_000 });
  await trades.getByTestId('trade-give').getByRole('checkbox').first().check();
  await trades.getByTestId('trade-take').getByRole('checkbox').first().check();
  await expect(trades.getByTestId('trade-preview')).toBeVisible();
  await both('trades');
  await audit(page, 'screens: a trade offer');

  await page.getByRole('button', { name: 'Start the season' }).click();
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await page.getByRole('button', { name: 'Simulate the rest…' }).click();
  await page.getByRole('button', { name: 'Simulate the rest of season 1' }).click();
  await expect(page.getByTestId('awards')).toBeVisible({ timeout: 60_000 });
  await openTab(page, 'Stats');
  await both('stats');
  const miles = page.getByTestId('milestones');
  const fifties = miles.getByRole('button', { name: /^Fifties/ });
  const n = Number(/\d+/.exec((await fifties.textContent()) ?? '')?.[0]);
  await fifties.click();
  await miles.getByRole('button', { name: `Show all ${n}` }).click();
  await expect(miles.getByRole('listitem')).toHaveCount(n);
  await audit(page, 'screens: leaders and milestones');

  await openTab(page, 'Awards');
  await page.getByRole('button', { name: 'Start season 2' }).click();
  const squad = page.getByTestId('retention-squad');
  await expect(squad).toBeVisible({ timeout: 20_000 });
  for (const i of [0, 3]) await squad.getByRole('checkbox').nth(i).check();
  await expect(page.getByTestId('retention-summary')).toContainText('Keeping 2 of 6');
  await both('retention');
  await audit(page, 'screens: retention');
  await page.getByRole('button', { name: 'Keep these 2' }).click();
  const revealed = page.getByTestId('retention-revealed');
  await expect(revealed).toBeVisible({ timeout: 20_000 });
  await expect(revealed).not.toContainText('A player');
  await both('reveal');
  await audit(page, 'screens: everyone’s picks');
  expect(findings.slice(before), report()).toEqual([]);
});
