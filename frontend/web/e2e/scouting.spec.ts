// Before a match (docs/adr/0077): the squad's facts in the trade window, then a suggested XI saved as it
// is, whom I meet, and my players' form once they have played. Needs DEV_LINEUP_MS and DEV_READY_MS of
// about 20 seconds. Throwaway example.test account.
import { expect, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, signUp } from '../test/e2e-steps';

test('squad facts, a suggested XI, the opponent and form', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(400_000);
  const before = findings.length;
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
  const run = Date.now().toString(36);
  await signUp(page, `scout.${run}@example.test`, 'Asha');
  await page.getByLabel('League name').fill(`Scout ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('scout password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  const squad = page.getByTestId('squad-report');
  await expect(squad).toContainText('18 players', { timeout: 40_000 });
  await expect(squad).toContainText('Dearest player');
  await both('squad');
  await audit(page, 'scouting: the squad');

  await page.getByRole('button', { name: 'Start the season' }).click();
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await page.getByRole('button', { name: 'Start the matches' }).click();
  const lineup = page.getByTestId('lineup');
  await expect(lineup).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('opponent')).toContainText('Never met');
  await lineup.getByRole('button', { name: 'Suggest my XI' }).click();
  await expect(
    lineup.getByRole('list', { name: 'Batting order' }).getByRole('listitem'),
  ).toHaveCount(11);
  await lineup.getByRole('button', { name: 'Save lineup' }).click();
  await page.getByRole('button', { name: 'Simulate quickly' }).click({ timeout: 60_000 });
  // My next match: the lineup has everyone's last match.
  await expect(lineup).toBeHidden();
  await expect(lineup).toContainText('Last match:', { timeout: 120_000 });
  await both('form');
  await audit(page, 'scouting: form and the opponent');
  expect(findings.slice(before), report()).toEqual([]);
});
