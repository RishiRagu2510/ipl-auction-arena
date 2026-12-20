// An owner who leaves the room mid-auction (owner question, 20 December 2026): the auction keeps
// running on the server's clock, the franchise simply does not bid while away, and on return the
// room catches up and bidding works again; leaving by another page or by closing the tab. Nothing
// pauses an auction but the creator's Pause button: it keeps going when the creator leaves, and
// when nobody is in the room at all.
// Throwaway example.test account.
import { expect, type Page, test } from '@playwright/test';
import { codes, createLeague, joinLeague, signUp } from '../test/e2e-steps';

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

/** Lots closed so far (sold or unsold), from the players list. */
const lotsDone = async (p: Page, leagueId: string) =>
  p.evaluate(async (id) => {
    const r = await (await fetch(`/api/leagues/${id}/auction/players`)).json();
    return r.players.filter((x: { status: string }) => x.status === 'SOLD' || x.status === 'UNSOLD')
      .length;
  }, leagueId);
test('the auction keeps going when the creator leaves, and when everyone leaves', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(360_000);
  const run = Date.now().toString(36);
  await signUp(page, `c.${run}@example.test`, 'Creator');
  const code = await createLeague(page, `Leave ${run}`, 'leave password', 'Punjab Kings');
  const league = page.url();
  const leagueId = new URL(league).pathname.split('/')[2] as string;
  const friend = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  await signUp(friend, `f.${run}@example.test`, 'Friend');
  await joinLeague(friend, code, 'leave password', 'Chennai Super Kings');
  await page.goto(`${league}/room`);
  await friend.goto(`${league}/room`);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  await expect(friend.getByTestId('room-status')).toHaveText('Live');
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await expect(friend.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });

  // 1. The creator closes the room; the friend keeps seeing the auction move.
  // A lot can stay open a while in a bidding war between bots, so wait for one to close.
  const before = await lotsDone(friend, leagueId);
  await page.close();
  await expect
    .poll(() => lotsDone(friend, leagueId), { timeout: 120_000, intervals: [2_000] })
    .toBeGreaterThan(before);
  await expect(friend.getByTestId('room-status')).toHaveText('Live');

  // 2. The friend leaves too: nobody in the room. The auction still moves.
  await friend.goto('/home');
  const t = await lotsDone(friend, leagueId);
  await expect
    .poll(() => lotsDone(friend, leagueId), { timeout: 120_000, intervals: [2_000] })
    .toBeGreaterThan(t);
});
