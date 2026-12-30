// The creator alone presses Skip to tournament: the squads are filled and the trade window opens
// by itself, still there after a reload, and the season starts. Throwaway example.test account.
import { expect, test } from '@playwright/test';
import { codes, signUp, toTrades } from '../test/e2e-steps';

test('one owner: skip to tournament, trade window, start the season', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(120_000);
  const run = Date.now().toString(36);
  await signUp(page, `solo.${run}@example.test`, 'Solo');
  await page.getByLabel('League name').fill(`Solo ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('solo password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/room`);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  await page.removeLocatorHandler(toTrades(page)); // here we look at that screen
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  const trades = page.getByTestId('trades');
  // The finished auction stays, with the squads filled, also after a reload; Continue moves on.
  const opens = page.getByTestId('opens-in');
  await expect(opens).toContainText(/ (10:00|9:\d\d)/, { timeout: 40_000 });
  await expect(page.getByText('Squad: 18/25')).toBeVisible();
  await page.screenshot({ path: info.outputPath('over.png') });
  await page.waitForTimeout(2000);
  await page.reload();
  await expect(opens).toContainText(/ 9:\d\d/);
  await expect(trades).toBeHidden();
  await toTrades(page).click();
  await expect(trades).toBeVisible({ timeout: 40_000 });
  await page.screenshot({ path: info.outputPath('trades.png') });
  await page.reload();
  await expect(trades).toBeVisible();
  await trades.getByRole('button', { name: 'Start the season' }).click();
  await trades.getByRole('button', { name: 'Yes, start the season' }).click();
  await expect(page.getByRole('button', { name: 'Start the matches' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('season.png') });
});
