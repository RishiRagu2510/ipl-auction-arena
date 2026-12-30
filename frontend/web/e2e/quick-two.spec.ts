// A friend is asked for a quick match, accepts, both play a ball, and the first one leaves; then the
// record against each other in the league's history (docs/adr/0072). Throwaway example.test accounts.
import { expect, type Page, test } from '@playwright/test';
import { codes, createLeague, joinLeague, openTab, signUp } from '../test/e2e-steps';

test('a quick match between two friends', async ({ page, browser }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(150_000);
  const run = Date.now().toString(36);
  const friend = await (await browser.newContext()).newPage();
  await signUp(page, `quick.a.${run}@example.test`, 'Asha');
  const code = await createLeague(page, `Quick ${run}`, 'quick password', 'Mumbai Indians');
  const league = page.url();
  // The invite link opens on joining, with the code filled in, after signing up.
  await signUp(friend, `quick.b.${run}@example.test`, 'Bala');
  await friend.goto(`/leagues?join=${code}`);
  await expect(friend.getByLabel('Room code')).toHaveValue(code);
  await joinLeague(friend, code, 'quick password', 'Chennai Super Kings');
  await expect(friend.getByTestId('room-code')).toBeVisible();
  for (const p of [page, friend]) await p.goto(`${league}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  const quick = (p: Page) => p.getByTestId('quick');
  // Friends come first in the list.
  await expect(quick(page).getByLabel('Play against')).toContainText('Chennai Super Kings (Bala)', {
    timeout: 40_000,
  });
  for (const p of [page, friend]) await openTab(p, 'Quick match');
  await quick(page).getByRole('button', { name: 'Ask to play' }).click();
  await expect(quick(page)).toContainText('Waiting for Bala to answer');
  await expect(quick(friend)).toContainText('Asha (Mumbai Indians) asks you for a quick match.');
  await quick(friend).getByRole('button', { name: 'Play', exact: true }).click();
  await quick(friend).getByRole('button', { name: 'Heads' }).click();
  const picks = (p: Page) => quick(p).getByTestId('hand-picks').locator('button:enabled');
  // Whoever won the toss chooses (or the clock does), then both pick.
  for (const p of [page, friend]) {
    const bat = quick(p).getByRole('button', { name: 'Bat first' });
    if (await bat.isVisible({ timeout: 500 }).catch(() => false)) await bat.click();
  }
  await expect(picks(page)).toHaveCount(5, { timeout: 15_000 });
  await Promise.all([picks(page).first().click(), picks(friend).nth(1).click()]);
  await expect(quick(page)).toContainText('Over 0.1');
  await expect(quick(friend)).toContainText('Over 0.1');
  await quick(page).getByRole('button', { name: 'Leave the quick match' }).click();
  for (const p of [page, friend]) await expect(quick(p).getByLabel('Play against')).toBeVisible();
  await page.goto(`${league}/history`);
  await page.getByRole('button', { name: 'Friends' }).click();
  await expect(page.getByTestId('rivals')).toContainText('Bala');
  await page.getByTestId('rivals').screenshot({ path: info.outputPath('rivals.png') });
});
