// The matchday's screens (docs/adr/0076): one owner swaps a player into a full XI, saves the lineup and
// plays an over; each screen is audited, and pictures are kept for a phone and a laptop. Needs
// DEV_LINEUP_MS and DEV_READY_MS of about 40 seconds. Throwaway example.test account.
import { expect, test } from '@playwright/test';
import { audit } from '../test/a11y';
import { codes, openTab, signUp } from '../test/e2e-steps';

test('the lineup, a live match and the table', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(400_000);
  const run = Date.now().toString(36);
  await signUp(page, `lineup.${run}@example.test`, 'Asha');
  await page.getByLabel('League name').fill(`Lineup ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('lineup password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  await page.getByRole('button', { name: 'Start the season' }).click({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await page.getByRole('button', { name: 'Start the matches' }).click();
  const both = async (what: string) => {
    for (const [size, width, height] of [
      ['phone', 375, 740],
      ['wide', 1200, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      await page.screenshot({ path: info.outputPath(`${what}-${size}.png`), fullPage: true });
    }
  };

  const lineup = page.getByTestId('lineup');
  await expect(lineup).toBeVisible({ timeout: 90_000 });
  const order = lineup.getByRole('list', { name: 'Batting order' }).getByRole('listitem');
  const put = lineup.getByRole('button', { name: /^Put .* in the XI$/ });
  // First matchday: nobody is picked yet. The first eleven listed, then one of them swapped.
  if (!(await order.count())) {
    for (let i = 0; i < 11; i++) await put.first().click();
    await expect(put).toHaveCount(0);
  }
  await expect(order).toHaveCount(11);
  const bat3 = (await order.nth(2).textContent()) ?? '';
  const swap = lineup.getByRole('button', { name: /^Swap in / }).first();
  const name = ((await swap.getAttribute('aria-label')) ?? '').replace('Swap in ', '');
  await swap.click();
  await expect(lineup).toContainText(`Who makes way for ${name}?`);
  await lineup
    .getByRole('button', { name: /^Swap out / })
    .nth(2)
    .click();
  await expect(order).toHaveCount(11);
  await expect(order.nth(2)).toContainText(name);
  expect(bat3).not.toContain(name);
  await lineup.getByRole('radio').nth(0).check();
  await lineup.getByRole('radio').nth(3).check();
  await lineup
    .getByRole('button', { name: /^Sub: make / })
    .first()
    .click();
  await both('lineup');
  await audit(page, 'lineup: a full XI');

  await page.getByRole('button', { name: 'Play over by over' }).click({ timeout: 90_000 });
  const picks = page.getByTestId('hand-picks').locator('button:enabled');
  const press = (b: string) => page.getByRole('button', { name: b, exact: true });
  for (let i = 0; i < 200; i++) {
    for (const b of [press('Continue'), press('Heads'), press('Bowl first')])
      if (await b.isVisible()) await b.click({ timeout: 2000 }).catch(() => {});
    if (await page.getByText(/Over 1\.[2-5]/).isVisible()) break;
    const n = await picks.count();
    if (n)
      await picks
        .nth(i % n)
        .click({ timeout: 2000 })
        .catch(() => {});
  }
  await expect(page.getByText(/Innings 1 · Over 1\./)).toBeVisible();
  await both('match');
  await audit(page, 'match: the second over');
  await openTab(page, 'Table');
  await expect(page.getByTestId('season-table')).toBeVisible();
  await both('table');
  await audit(page, 'table');
});
