// An owner who leaves the room mid-auction (owner question, 20 December 2026): the auction keeps
// running on the server's clock, the franchise simply does not bid while away, and on return the
// room catches up and bidding works again; leaving by another page or by closing the tab.
// Throwaway example.test account.
import { expect, test } from '@playwright/test';
import { codes, createLeague, signUp } from '../test/e2e-steps';

test('leave the room mid-auction, come back, and bid', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(120_000);
  const run = Date.now().toString(36);
  await signUp(page, `away.${run}@example.test`, 'Away');
  await createLeague(page, `Away ${run}`, 'away password', 'Punjab Kings');
  const league = page.url();
  await page.goto(`${league}/room`);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await expect(page.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });

  // Away on another page of the game, then back: live again, with the lot on show.
  await page.goto('/home');
  await page.waitForTimeout(5_000);
  await page.goto(`${league}/room`);
  await expect(page.getByTestId('room-status')).toHaveText('Live', { timeout: 15_000 });
  // The auction kept going meanwhile: live bids arrive again.
  await expect(page.getByTestId('room-feed')).toContainText(' bids ', { timeout: 15_000 });

  // The tab closed altogether, then a new one: live again, and a bid lands.
  const context = page.context();
  await page.close();
  await new Promise((r) => setTimeout(r, 5_000));
  const back = await context.newPage();
  await back.goto(`${league}/room`);
  await expect(back.getByTestId('room-status')).toHaveText('Live', { timeout: 15_000 });
  await expect
    .poll(
      async () => {
        if (
          await back
            .getByTestId('bid-button')
            .isEnabled()
            .catch(() => false)
        )
          await back.keyboard.press('b');
        return (await back.getByTestId('room-feed').textContent()) ?? '';
      },
      { timeout: 60_000, intervals: [500] },
    )
    .toContain('PBKS bids');
});
