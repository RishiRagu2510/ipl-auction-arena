// The trade window in the browser (owner decisions, 20 December 2026; docs/adr/0065): two owners
// end the auction early (Skip to tournament), the trade window opens, one offers a swap with its
// effect shown first, the other accepts, everyone sees the trade, and the creator starts the
// season. The card is checked for accessibility (WCAG 2.2 AA, as in ADR 0057).
// Throwaway example.test accounts.
import { expect, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, createLeague, joinLeague, signUp } from '../test/e2e-steps';

test('trade window: offer, accept, see it, start the season', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(240_000);
  const run = Date.now().toString(36);
  await signUp(page, `trader.${run}@example.test`, 'Trader');
  const code = await createLeague(page, `Trades ${run}`, 'trade password', 'Mumbai Indians');
  const room = `${page.url()}/room`;
  const friend = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  await signUp(friend, `partner.${run}@example.test`, 'Partner');
  await joinLeague(friend, code, 'trade password', 'Chennai Super Kings');
  await page.goto(room);
  await friend.goto(room);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  await expect(friend.getByTestId('room-status')).toHaveText('Live');

  // End the auction at once: every player left counts as unsold; squads are filled.
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await expect(page.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();

  const card = page.getByTestId('trades');
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(friend.getByTestId('trades')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('room-feed')).toContainText('The trade window is open');
  await audit(page, 'trades: window open');

  // The offer: his first player for her first; the effect shows before sending.
  const give = card.getByTestId('trade-give').getByRole('checkbox').first();
  const take = card.getByTestId('trade-take').getByRole('checkbox').first();
  const gaveName = ((await give.locator('xpath=..').textContent()) ?? '').split(' · ')[0] as string;
  const tookName = ((await take.locator('xpath=..').textContent()) ?? '').split(' · ')[0] as string;
  await give.check();
  await take.check();
  await expect(card.getByTestId('trade-preview')).toContainText('After the trade: your purse');
  await audit(page, 'trades: an offer with its effect');
  await card.getByRole('button', { name: 'Send offer' }).click();
  await expect(card.getByTestId('offers-from-me')).toContainText(gaveName);

  // She sees it and accepts.
  const offers = friend.getByTestId('offers-for-me');
  await expect(offers).toContainText(`${gaveName}`, { timeout: 15_000 });
  await audit(friend, 'trades: an offer to answer');
  await offers.getByRole('button', { name: 'Accept' }).click();

  // Everyone sees the trade; the room says so.
  await expect(card.getByTestId('trades-done')).toContainText(
    `${gaveName} to Chennai Super Kings`,
    {
      timeout: 15_000,
    },
  );
  await expect(card.getByTestId('trades-done')).toContainText(tookName);
  await expect(page.getByTestId('room-feed')).toContainText('made a trade');

  // The creator starts the season: the matches can begin.
  await card.getByRole('button', { name: 'Start the season' }).click();
  await card.getByRole('button', { name: 'Yes, start the season' }).click();
  await expect(page.getByTestId('trades')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Start the matches' })).toBeVisible({
    timeout: 15_000,
  });
  expect(findings, report()).toEqual([]);
});
