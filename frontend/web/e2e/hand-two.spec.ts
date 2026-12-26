// Two owners play hand cricket against each other in two browsers: both picks count, neither sees
// the other's, and when one leaves, the computer takes over until he is back. Throwaway example.test
// accounts. Needs short steps (DEV_LINEUP_MS and DEV_READY_MS of about 20 to 40 seconds).
import { expect, type Page, test } from '@playwright/test';
import { codes, joinLeague, signUp } from '../test/e2e-steps';

test('hand cricket between two owners', async ({ page, browser }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(600_000);
  const run = Date.now().toString(36);
  const friend = await (await browser.newContext()).newPage();
  await signUp(page, `duo.a.${run}@example.test`, 'Asha');
  await signUp(friend, `duo.b.${run}@example.test`, 'Bala');
  await page.getByLabel('League name').fill(`Duo ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('duo password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  const league = page.url();
  const code = ((await page.getByTestId('room-code').textContent()) ?? '').trim();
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
  // The friend takes the franchise I meet first.
  const meet = page.getByText(/^You play .* \((home|away)\)\.$/);
  await expect(meet).toBeVisible({ timeout: 30_000 });
  const rival = /^You play (.*) \(/.exec((await meet.textContent()) ?? '')?.[1] as string;
  await joinLeague(friend, code, 'duo password', rival);
  await expect(friend).toHaveURL(/\/league\/[0-9a-f-]+$/);
  await friend.goto(`${league}/room`);
  const both = [page, friend];
  for (const p of both)
    await p.getByRole('button', { name: 'Play over by over' }).click({ timeout: 90_000 });
  const picks = (p: Page) => p.getByTestId('hand-picks').locator('button:enabled');
  const score = (p: Page) => p.locator('[data-testid^="hand-"] .font-semibold').first();
  const tidy = async (p: Page) => {
    for (const name of ['Continue', 'Heads', 'Bowl first']) {
      const b = p.getByRole('button', { name, exact: true });
      if (await b.isVisible()) await b.click({ timeout: 2000 }).catch(() => {});
    }
  };
  const over = (p: Page) => p.getByText(/Innings \d · Over/);
  // One over and more, both picking at once; both see the same score.
  for (let i = 0; i < 400; i++) {
    await Promise.all(both.map(tidy));
    if (
      /Over 1\.[1-5]/.test(
        (await over(page)
          .textContent({ timeout: 500 })
          .catch(() => '')) ?? '',
      )
    )
      break;
    await Promise.all(
      both.map(async (p, k) => {
        const n = await picks(p).count();
        if (n)
          await picks(p)
            .nth((i + k) % n)
            .click({ timeout: 1000 })
            .catch(() => {});
      }),
    );
  }
  await expect(over(page)).toContainText(/Over 1\./);
  await page.screenshot({ path: info.outputPath('asha.png'), fullPage: true });
  await friend.screenshot({ path: info.outputPath('bala.png'), fullPage: true });
  expect(await score(page).textContent()).toBe(await score(friend).textContent());
  // The friend leaves. Two balls wait for the clock; then the computer plays for him.
  await friend.goto('about:blank');
  const pickOnce = async (p: Page, k = 0) => {
    await tidy(p);
    const n = await picks(p).count();
    if (n)
      await picks(p)
        .nth(k % n)
        .click({ timeout: 1000 })
        .catch(() => {});
  };
  const away = page.getByTestId('away-line');
  await expect
    .poll(
      async () => {
        await pickOnce(page);
        return away.isVisible();
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  await expect(away).toContainText(`The computer is playing for ${rival}`);
  await page.screenshot({ path: info.outputPath('away.png'), fullPage: true });
  // He comes back, picks a number, and his side is his again.
  await friend.goto(`${league}/room`);
  await expect(friend.getByText(/so the computer is playing for you/)).toBeVisible();
  await friend.screenshot({ path: info.outputPath('back.png'), fullPage: true });
  await pickOnce(friend);
  await pickOnce(page);
  await expect(away).toBeHidden();
  // He leaves for good: my picks finish the match, with a chase line on the way.
  await friend.close();
  await page.getByRole('button', { name: 'Sound off' }).click();
  await expect(page.getByRole('button', { name: 'Sound on' })).toBeVisible();
  const best = page.getByTestId('player-of-match');
  let chased = '';
  await expect
    .poll(
      async () => {
        for (let k = 0; k < 5; k++) await pickOnce(page, k);
        const chase = page.getByTestId('chase-line');
        if (!chased && (await chase.isVisible())) {
          chased = (await chase.textContent().catch(() => '')) ?? '';
          await page.screenshot({ path: info.outputPath('chase.png'), fullPage: true });
        }
        return best.isVisible();
      },
      { timeout: 240_000, intervals: [50] },
    )
    .toBe(true);
  expect(chased).toMatch(/need \d+ runs? from \d+ balls?|Super Over/);
  await page.screenshot({ path: info.outputPath('best.png'), fullPage: true });
});
