// The trade window in the browser (owner decisions, 20 December 2026; docs/adr/0065): two owners
// end the auction early (Skip to tournament), the trade window opens, one offers a swap with its
// effect shown first, the other accepts, everyone sees the trade, and the creator starts the
// season. The card is checked for accessibility (WCAG 2.2 AA, as in ADR 0057).
// Throwaway example.test accounts.
import { expect, type Locator, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, createLeague, joinLeague, signUp } from '../test/e2e-steps';

/** The first player in a list without the overseas mark. */
const firstIndian = (list: Locator) =>
  list.getByRole('listitem').filter({ hasNotText: 'Overseas' }).getByRole('checkbox').first();

test('trade window: offer, accept, see it, start the season', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(100_000);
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

  // The offer: an Indian player for an Indian player, so the overseas limit allows it whatever the
  // draw gave them; the effect shows before sending.
  await card.getByRole('radio', { name: 'Chennai Super Kings' }).check();
  const give = firstIndian(card.getByTestId('trade-give'));
  const take = firstIndian(card.getByTestId('trade-take'));
  const nameOf = (box: Locator) =>
    box.evaluate((e) => e.closest('label')?.querySelector('span span')?.textContent ?? '');
  const gaveName = await nameOf(give);
  const tookName = await nameOf(take);
  expect(gaveName).not.toBe('');
  await give.check();
  await take.check();
  await expect(card.getByTestId('trade-preview')).toContainText('After the trade');
  await expect(card.getByRole('button', { name: 'Send offer' })).toBeEnabled();
  // Not half under the tabs, wherever the last click left the page.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300); // its colour has finished changing
  await audit(page, 'trades: an offer with its effect');
  await card.getByRole('button', { name: 'Send offer' }).click();
  await expect(card.getByTestId('offers-from-me')).toContainText(gaveName);

  // She sees it and accepts.
  const offers = friend.getByTestId('offers-for-me');
  await expect(offers).toContainText(`${gaveName}`, { timeout: 15_000 });
  await audit(friend, 'trades: an offer to answer');
  await offers.getByRole('button', { name: 'Accept' }).click();

  // Everyone sees the trade; the room says so.
  // Bots may have traded too, so look for ours.
  await expect(card.getByTestId('trades-done')).toContainText(gaveName, { timeout: 15_000 });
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
