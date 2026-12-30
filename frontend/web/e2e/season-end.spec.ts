// The end of a season: every award on one card, ready to share, in the room and in the history;
// and a quick reaction in the room. Throwaway example.test account. Uses short steps
// (DEV_LINEUP_MS, DEV_READY_MS of about 15 to 30 seconds).
import { expect, test } from '@playwright/test';
import { codes, openHistoryTab, openTab, signUp } from '../test/e2e-steps';

test('season awards, sharing and reactions', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(300_000);
  const run = Date.now().toString(36);
  await signUp(page, `end.${run}@example.test`, 'End');
  await page.getByLabel('League name').fill(`End ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('end password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  const league = page.url();
  await page.goto(`${league}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Fire' }).click();
  await expect(page.getByTestId('reactions-shown').locator('li')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('reaction.png') });
  await expect(page.getByTestId('reactions-shown').locator('li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  await page.getByRole('button', { name: 'Start the season' }).click({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await page.getByRole('button', { name: 'Start the matches' }).click();
  await page.getByRole('button', { name: 'Simulate the rest…' }).click();
  await page.getByRole('button', { name: 'Simulate the rest of season 1' }).click();
  const awards = page.getByTestId('awards');
  await expect(awards).toBeVisible({ timeout: 60_000 });
  for (const word of ['Champion', 'Runner-up', 'Orange Cap', 'Purple Cap', 'Most Sixes', 'MVP'])
    await expect(awards).toContainText(word);
  const text = async () =>
    new URL((await awards.getByTestId('share').getAttribute('href')) ?? '').searchParams.get(
      'text',
    );
  const shared = await text();
  expect(shared).toMatch(/^🏏 Auction Arena: season 1\n🏆 Champion: /);
  await page.screenshot({ path: info.outputPath('awards.png'), fullPage: true });
  // The rest is in tabs, left to right; the arrow keys move between them.
  const tabs = page.getByRole('tablist', { name: 'Season sections' });
  await expect(tabs.getByRole('tab')).toHaveText([
    'Awards',
    'Best XI',
    'Predictions',
    'Table',
    'Stats',
    'Quick match',
    'Chat',
  ]);
  await expect(page.getByTestId('season-table')).toBeHidden();
  await openTab(page, 'Predictions');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('season-table')).toBeVisible();
  await expect(awards).toBeHidden();
  await page.screenshot({ path: info.outputPath('table.png'), fullPage: true });
  await page.keyboard.press('End');
  await expect(page.getByTestId('chat-input')).toBeVisible();
  // The same card and a scorecard to share, in the league's history.
  await page.goto(`${league}/history?season=1`);
  await expect(awards).toBeVisible();
  expect(await text()).toBe(shared);
  await page.screenshot({ path: info.outputPath('history-awards.png'), fullPage: true });
  await page.getByRole('button', { name: 'Trophies' }).click();
  await page.screenshot({ path: info.outputPath('trophies.png'), fullPage: true });
  await page.goBack();
  await openHistoryTab(page, 'Matches');
  await page.getByTestId('history-matches').getByRole('button').first().click();
  await expect(page.getByTestId('scorecard').getByTestId('share')).toBeVisible();
  await page.screenshot({ path: info.outputPath('scorecard.png'), fullPage: true });
});
