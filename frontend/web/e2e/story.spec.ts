// The season's story (docs/adr/0075): the playoff race while the league stage is on, then the
// milestones, the team of the season and a match's charts. Throwaway example.test account. Short
// steps, as season-end.spec.ts.
import { expect, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, openTab, signUp } from '../test/e2e-steps';

test('the playoff race, milestones, match charts and team of the season', async ({
  page,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 375, height: 740 });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  const run = Date.now().toString(36);
  await signUp(page, `story.${run}@example.test`, 'Asha');
  await page.getByLabel('League name').fill(`Story ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('story password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  const league = page.url();
  await page.goto(`${league}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  await page.getByRole('button', { name: 'Start the season' }).click({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await page.getByRole('button', { name: 'Start the matches' }).click();
  // The first matchday plays when its two steps end.
  const race = page.getByTestId('playoff-race');
  await openTab(page, 'Table');
  await expect(race).toBeVisible({ timeout: 90_000 });
  await race.getByText('What every team needs').click();
  await expect(race.getByRole('listitem')).toHaveCount(10);
  await audit(page, 'story: playoff race');
  expect(await wide()).toBe(false);
  await page.getByTestId('season-table').screenshot({ path: info.outputPath('race.png') });

  await openTab(page, 'Matches');
  await page.getByRole('button', { name: 'Simulate the rest…' }).click();
  await page.getByRole('button', { name: 'Simulate the rest of season 1' }).click();
  const team = page.getByTestId('team-of-season');
  await expect(page.getByTestId('awards')).toBeVisible({ timeout: 60_000 });
  await openTab(page, 'Best XI');
  await expect(team.getByRole('listitem')).toHaveCount(11, { timeout: 60_000 });
  await expect(race).toHaveCount(0);
  await audit(page, 'story: team of the season');
  expect(await wide()).toBe(false);
  await team.screenshot({ path: info.outputPath('team.png') });
  await openTab(page, 'Stats');
  await audit(page, 'story: milestones');
  await page.getByTestId('milestones').screenshot({ path: info.outputPath('milestones.png') });

  await page.goto(`${league}/history?season=1`);
  await page.getByTestId('history-matches').getByRole('button').first().click();
  const story = page.getByTestId('match-story');
  await expect(story).toContainText('best partnership');
  await expect(story.getByTestId('over-bars').first().getByRole('listitem')).toHaveCount(20);
  await story.getByTestId('over-bars').first().getByRole('listitem').nth(18).click();
  await expect(story.getByTestId('over-said').first()).toContainText('Over 19: ');
  await story.screenshot({ path: info.outputPath('match.png') });
  await audit(page, 'story: match');
  expect(await wide()).toBe(false);
  expect(findings, report()).toEqual([]);
});
