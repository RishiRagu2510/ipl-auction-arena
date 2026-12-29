// Match predictions (docs/adr/0074) in the room: pick a winner before the matches start, see the
// picks and the leaderboard after. Throwaway example.test account. Short steps, as season-end.spec.ts.
import { expect, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, openTab, signUp } from '../test/e2e-steps';

test('predict the matches, then see the leaderboard', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 375, height: 740 });
  const run = Date.now().toString(36);
  await signUp(page, `predict.${run}@example.test`, 'Asha');
  await page.getByLabel('League name').fill(`Predict ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('predict password');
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
  const card = page.getByTestId('predictions');
  await openTab(page, 'Predictions');
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.getByText('Pick later matchdays now').click();
  // One pick for every match: the first team that may be backed.
  const matches = card.locator('fieldset');
  const n = await matches.count();
  expect(n).toBe(20);
  for (let i = 0; i < n; i++) {
    const b = matches.nth(i).locator('button:enabled').first();
    await b.click();
    await expect(matches.nth(i).locator('button[aria-pressed=true]')).toHaveCount(1);
  }
  await expect(card.getByText('Your match: you can only back your team.')).toHaveCount(4);
  // A button half under the bottom bar, wherever the last click left the page, is no small target.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await audit(page, 'predictions: picking');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(wide).toBe(false);
  await card.screenshot({ path: info.outputPath('picking.png') });
  await openTab(page, 'Matches');
  await page.getByRole('button', { name: 'Start the matches' }).click();
  await page.getByRole('button', { name: 'Simulate the rest…' }).click();
  await page.getByRole('button', { name: 'Simulate the rest of season 1' }).click();
  await expect(page.getByTestId('awards')).toBeVisible({ timeout: 60_000 });
  await expect(card.getByTestId('predictions-table')).toContainText('of 20');
  await expect(page.getByTestId('awards')).toContainText('Best predictor');
  await openTab(page, 'Predictions');
  await audit(page, 'predictions: leaderboard');
  await page.screenshot({ path: info.outputPath('after.png'), fullPage: true });
  expect(findings, report()).toEqual([]);
});
