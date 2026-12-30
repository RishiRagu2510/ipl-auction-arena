// Right to match on the screen (docs/adr/0079): in a mini auction Bala wins a player Asha released; she
// names a price and he answers it. Both screens are audited and pictures are kept. Needs a quick bid clock
// and a long right-to-match step: DEV_AUCTION_TIMER_MS=1500, DEV_RTM_TIMER_MS=90000. Throwaway
// example.test accounts.
import { expect, type Page, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, createLeague, joinLeague, signUp } from '../test/e2e-steps';

test('name a price for a released player, and answer it', async ({ page, browser }, info) => {
  test.skip(!codes || !process.env.DEV_RTM_TIMER_MS, 'needs DEV_EMAIL_LOG and DEV_RTM_TIMER_MS');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(560_000);
  const before = findings.length;
  const run = Date.now().toString(36);
  const picture = async (page: Page, what: string) => {
    for (const [size, width, height] of [
      ['phone', 375, 740],
      ['wide', 1200, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      await page.screenshot({ path: info.outputPath(`${what}-${size}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
  };
  await signUp(page, `rtm.${run}@example.test`, 'Asha');
  const code = await createLeague(page, `Match ${run}`, 'match password', 'Mumbai Indians');
  const league = page.url();
  const bala = await (await browser.newContext()).newPage();
  await signUp(bala, `rtm2.${run}@example.test`, 'Bala');
  await joinLeague(bala, code, 'match password', 'Chennai Super Kings');
  await expect(bala).toHaveURL(/\/league\/[0-9a-f-]+$/);
  for (const p of [page, bala]) await p.goto(`${league}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  await page.getByRole('button', { name: 'Start the season' }).click({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await page.getByRole('button', { name: 'Simulate the rest…' }).click();
  await page.getByRole('button', { name: 'Simulate the rest of season 1' }).click();
  await page.getByRole('button', { name: 'Start season 2' }).click({ timeout: 60_000 });
  await expect(page.getByTestId('retention-squad')).toBeVisible({ timeout: 20_000 });
  const mine = (await page.getByTestId('retention-squad').getByRole('listitem').allTextContents())
    .map((t) => /^(.*?)(Batter|Keeper|All-rounder|Pace|Spin)/.exec(t)?.[1] ?? '')
    .filter(Boolean);
  expect(mine.length).toBeGreaterThan(17);
  for (const p of [page, bala])
    await p.getByRole('button', { name: 'Keep nobody' }).click({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Start the season 2 auction' }).click({ timeout: 30_000 });

  // Bala goes for whoever Asha released, until he wins one and she is asked. Bots are passed.
  const box = page.getByTestId('rtm-box');
  const use = page.getByTestId('rtm-use');
  const won = () => box.getByText('Chennai Super Kings won').isVisible();
  for (const until = Date.now() + 300_000; Date.now() < until && !(await won()); ) {
    if (await use.isVisible()) {
      if (!(await won()))
        await page
          .getByTestId('rtm-pass')
          .click({ timeout: 500 })
          .catch(() => {});
      continue;
    }
    const player = await bala
      .getByTestId('lot-player')
      .textContent({ timeout: 100 })
      .catch(() => null);
    const bid = bala.getByTestId('bid-button');
    if (
      player &&
      mine.includes(player) &&
      (await bid.isEnabled({ timeout: 100 }).catch(() => false))
    )
      await bid.click({ timeout: 300 }).catch(() => {});
    else await page.waitForTimeout(50);
  }

  await expect(box).toContainText('Chennai Super Kings won');
  const price = page.getByTestId('rtm-price');
  const least = Number(await price.inputValue());
  await price.fill(String(least / 2));
  await expect(use).toBeDisabled();
  await expect(box).toContainText('Name a price from');
  await price.fill(String(least));
  await page.getByRole('button', { name: '+₹1 Cr' }).click();
  expect(Number(await price.inputValue())).toBeCloseTo(least + 1, 2);
  await expect(box).toContainText('may pay');
  await picture(page, 'name');
  await audit(page, 'rtm: name a price');
  await expect(bala.getByTestId('rtm-text')).toContainText('may name a price');
  await use.click();

  const his = bala.getByTestId('rtm-box');
  await expect(his).toContainText('Mumbai Indians want');
  await picture(bala, 'answer');
  await audit(bala, 'rtm: answer a price');
  await expect(box).toContainText('may pay more, once');
  await his.getByTestId('rtm-no-raise').click();
  await expect(page.getByTestId('room-feed')).toContainText(/Sold to MI for .* by right to match/);
  expect(findings.slice(before), report()).toEqual([]);
});
