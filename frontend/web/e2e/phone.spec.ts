// Every screen on a phone (docs/adr/0072): nothing sticks out sideways, and every button is big
// enough to press. One owner plays from sign-up to season 2's retention window. Needs DEV_LINEUP_MS
// and DEV_READY_MS of about 20 seconds. Throwaway example.test account.
import { expect, type Page, test } from '@playwright/test';
import { codes, openHistoryTab, openTab, signUp } from '../test/e2e-steps';

test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });

/** What is wrong with the page as it stands: wider than the phone, or a tiny button. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const wide = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > wide)
      out.push(`page is ${document.documentElement.scrollWidth} px wide`);
    const scrolls = (e: Element | null): boolean =>
      e !== null &&
      e !== document.body &&
      (/(auto|scroll|hidden)/.test(getComputedStyle(e).overflowX) || scrolls(e.parentElement));
    for (const e of document.querySelectorAll('main *, header *')) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || e.closest('.sr-only, svg')) continue;
      const text = (e.textContent ?? '').trim().slice(0, 40);
      if (r.right > wide + 1 && !scrolls(e.parentElement))
        out.push(`${e.tagName} "${text}" ends at ${Math.round(r.right)}`);
      // WCAG 2.2 AA: 24 px, except links inside a sentence.
      if (e.tagName === 'BUTTON' && (r.width < 24 || r.height < 24))
        out.push(`button "${text}" is ${Math.round(r.width)} x ${Math.round(r.height)}`);
    }
    return out;
  });

test('every screen fits a phone', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(400_000);
  const found: string[] = [];
  let n = 0;
  const look = async (screen: string) => {
    await page.waitForTimeout(300);
    found.push(...(await faults(page)).map((x) => `${screen}: ${x}`));
    const file = `${String(++n).padStart(2, '0')}-${screen.replace(/\W+/g, '-')}.png`;
    await page.screenshot({ path: info.outputPath(file), fullPage: true });
  };
  const run = Date.now().toString(36);
  await page.goto('/sign-in');
  await look('sign in');
  await page.goto('/how-to-play');
  await expect(page.getByRole('heading', { name: 'How to play' })).toBeVisible();
  await look('how to play');
  await signUp(page, `phone.${run}@example.test`, 'Phone Tester With A Long Name');
  await look('my leagues');
  await page.getByLabel('League name').fill(`Phone league with a long name ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('phone password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page.getByTestId('room-code')).toBeVisible();
  const league = page.url();
  await look('league page');
  await page.goto(`${league}/room`);
  await expect(page.getByRole('button', { name: 'Start the auction' })).toBeEnabled();
  await expect(page.getByTestId('chat-input')).toBeVisible(); // chat, also outside the auction
  await look('room before the auction');
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await expect(page.getByTestId('bid-button')).toBeVisible();
  for (const tab of ['Squads', 'Players', 'Chat', 'Feed']) {
    await page.getByRole('tab', { name: tab }).click();
    await look(`auction ${tab}`);
  }
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await look('skip question');
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  await expect(page.getByRole('button', { name: 'Start the season' })).toBeVisible({
    timeout: 40_000,
  });
  await look('trades');
  // A quick match, to its end.
  const quick = page.getByTestId('quick');
  await openTab(page, 'Quick match');
  await quick.getByRole('button', { name: 'Play hand cricket' }).click();
  const press = (name: string) => quick.getByRole('button', { name, exact: true });
  const close = press('Close');
  for (let i = 0; i < 600 && !(await close.isVisible()); i++) {
    for (const b of [press('Continue'), press('Heads'), press('Bowl first')])
      if (await b.isVisible()) await b.click({ timeout: 2000 }).catch(() => {});
    const pick = quick.getByTestId('hand-picks').locator('button:enabled');
    const k = await pick.count();
    if (k)
      await pick
        .nth(i % k)
        .click({ timeout: 2000 })
        .catch(() => {});
    if (i === 8) await look('quick match');
    if (i === 9 && (await press('My team').isVisible())) {
      await press('My team').click();
      await look('my team during a match');
      await press('Live').click();
    }
  }
  await expect(quick.getByTestId('player-of-match')).toBeVisible();
  await look('quick match over');
  await close.click();
  await expect(quick.getByRole('button', { name: 'Play hand cricket' })).toBeVisible();
  await openTab(page, 'Trades');
  await page.getByRole('button', { name: 'Start the season' }).click();
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await expect(page.getByRole('button', { name: 'Start the matches' })).toBeVisible();
  await look('season before the matches');
  for (const tab of [
    'Results',
    'Predictions',
    'Table',
    'Stats',
    'Quick match',
    'Chat',
    'Matches',
  ]) {
    await openTab(page, tab);
    await look(`season ${tab}`);
  }
  await page.getByRole('button', { name: 'Start the matches' }).click();
  await expect(page.getByTestId('lineup')).toBeVisible({ timeout: 90_000 });
  await look('lineup');
  await page.getByRole('button', { name: 'Play over by over' }).click({ timeout: 60_000 });
  await expect(page.locator('[data-testid^="hand-"]').first()).toBeVisible();
  await look('season match');
  await page.getByRole('button', { name: 'Simulate the rest…' }).click();
  await page.getByRole('button', { name: 'Simulate the rest of season 1' }).click();
  await expect(page.getByTestId('awards')).toBeVisible({ timeout: 60_000 });
  await look('season over');
  await page.getByRole('button', { name: 'Start season 2' }).click();
  await expect(page.getByText('Season 2: retention')).toBeVisible({ timeout: 20_000 });
  await look('retention');
  await page.goto(`${league}/history?season=1`);
  for (const tab of ['Awards', 'Best XI', 'Table', 'Stats', 'Squads', 'Auction', 'Matches']) {
    await openHistoryTab(page, tab);
    await look(`history ${tab}`);
  }
  await page.getByRole('button', { name: 'Trophies' }).click();
  await expect(page.getByTestId('trophy-cabinet')).toBeVisible();
  await look('trophies');
  await page.goto(`${league}/history?season=1&tab=MATCHES`);
  await page.getByTestId('history-matches').getByRole('button').first().click();
  await expect(page.getByTestId('scorecard')).toBeVisible();
  await look('scorecard');
  await page.goto(`${league}/history?view=players`);
  await expect(page.getByRole('button', { name: 'Players' })).toBeVisible();
  await look('players');
  await page.goto('/settings');
  await expect(page.getByTestId('reminder-switches')).toBeVisible();
  await look('settings');
  expect(found).toEqual([]);
});
