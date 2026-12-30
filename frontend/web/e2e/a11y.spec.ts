// The accessibility audit (ROADMAP P7-03; docs/adr/0057): WCAG 2.2 AA on every screen, owner
// decision 20 December 2026; the dev-only 3D test page is left out. Checks per screen state in
// test/a11y.ts. The server needs the fast dev clock with slow match steps, so each screen stays up
// while it is checked: DEV_LINEUP_MS=60000 DEV_CALL_MS=30000 (and E2E_ADMIN_EMAIL for the admin
// test). Throwaway example.test accounts.
import { appendFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { audit, findings, report, zoomAllowed } from '../test/a11y';
import {
  codeFor,
  codes,
  createLeague,
  openHistoryTab,
  openTab,
  signInOrUp,
  signUp,
  skipTour,
} from '../test/e2e-steps';

// Each test's findings are appended to one report (a failed test restarts the worker).
test.afterEach(() => {
  appendFileSync('test-results/a11y-report.txt', `${report()}\n`);
  findings.length = 0;
});

test('before the auction: sign-in to the league room', async ({ page, browser, baseURL }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'the checks set their own widths');
  test.setTimeout(5 * 60_000);
  const run = Date.now().toString(36);
  const email = `a11y.${run}@example.test`;

  await page.goto('/sign-in');
  await zoomAllowed(page);
  await audit(page, 'sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await audit(page, 'sign-in: code');
  await page.getByLabel('6-digit code').fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await audit(page, 'sign-in: wrong code');
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await audit(page, 'welcome');
  await page.getByLabel('Your name in leagues').fill('Meera');
  await page.getByLabel(/I accept the/).check();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByRole('alert')).toContainText('18 or older');
  await audit(page, 'welcome: error');
  await page.getByLabel('I am 18 or older.').check();
  await page.getByRole('button', { name: 'Start playing' }).click();
  const tour = page.getByTestId('tour');
  for (let i = 1; i <= 6; i++) {
    await expect(tour).toContainText(`Step ${i} of 6`);
    await audit(page, `tour: step ${i}`);
    await tour.getByRole('button', { name: i < 6 ? 'Next' : 'Let’s play' }).click();
  }
  await expect(page.getByRole('heading', { name: 'My leagues' })).toBeVisible();
  await audit(page, 'my leagues (empty)');

  for (const [path, name] of [
    ['/terms', 'terms'],
    ['/privacy', 'privacy'],
    ['/no-such-page', 'not found'],
    ['/settings', 'settings'],
  ] as const) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await audit(page, name);
  }

  // The updated-terms screen (P3-05), stood in for as in terms.spec.ts.
  await page.route('**/api/me', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), state: 'NEEDS_TERMS' } });
  });
  await page.goto('/home');
  await expect(page.getByRole('heading', { name: 'The terms have changed' })).toBeVisible();
  await audit(page, 'updated terms');
  await page.unroute('**/api/me');

  await page.goto('/home');
  const roomCode = await createLeague(
    page,
    `A11y League ${run}`,
    'a11y password',
    'Mumbai Indians',
  );
  const leagueUrl = page.url();
  await audit(page, 'league lobby (creator)');
  const friend = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  await friend.goto('/');
  await friend.getByLabel('Email').fill(`a11y.f.${run}@example.test`);
  await friend.getByRole('button', { name: 'Email me a code' }).click();
  await friend.getByLabel('6-digit code').fill(await codeFor(`a11y.f.${run}@example.test`));
  await friend.getByRole('button', { name: 'Sign in' }).click();
  await friend.getByLabel('Your name in leagues').fill('Dev');
  await friend.getByLabel(/I accept the/).check();
  await friend.getByLabel('I am 18 or older.').check();
  await friend.getByRole('button', { name: 'Start playing' }).click();
  await skipTour(friend);
  await friend.getByRole('button', { name: 'Join league' }).waitFor();
  const join = friend.locator('section', { hasText: 'Join a league' });
  await join.getByLabel('Room code').fill(roomCode);
  await join.getByLabel('Room password').fill('a11y password');
  await join.getByRole('button', { name: 'Join league' }).click();
  await expect(join.getByRole('radio').first()).toBeAttached();
  await audit(friend, 'join: pick a franchise');
  await join.getByRole('radio', { name: 'Chennai Super Kings' }).check();
  await join.getByRole('button', { name: 'Join league' }).click();
  await expect(friend.getByRole('heading', { name: `A11y League ${run}` })).toBeVisible();
  await audit(friend, 'league lobby (member)');
  await page.goto('/home');
  await audit(page, 'my leagues (one league)');
  await page.goto(`${leagueUrl}/history`);
  await page.waitForLoadState('networkidle');
  await audit(page, 'history (before season 1)');
  await page.goto(`${leagueUrl}/room`);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  await audit(page, 'room before the auction');
  expect(findings, report()).toEqual([]);
});

test('the live room panels: players list, commentary, phone tabs; renaming', async ({
  page,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'the checks set their own widths');
  test.setTimeout(5 * 60_000);
  const before = findings.length;
  const run = Date.now().toString(36);
  await signUp(page, `a11y.p.${run}@example.test`, 'Ravi');
  await createLeague(page, `A11y Panels ${run}`, 'a11y password', 'Delhi Capitals');
  const room = `${page.url()}/room`;
  await page.goto(room);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await expect(page.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });

  // The commentary strip, switched on.
  await page.getByTestId('commentary-switch').click();
  await expect(page.getByTestId('commentary')).toBeVisible({ timeout: 30_000 });
  await audit(page, 'room: commentary on');

  // The players list on each tab, once some lots have closed; then searched and filtered.
  const list = page.getByTestId('players-list');
  await expect
    .poll(async () => (await list.getByRole('tab', { name: /Sold/ }).textContent()) ?? '', {
      timeout: 90_000,
    })
    .toMatch(/[1-9]/);
  for (const tab of ['Sold', 'Unsold', 'Upcoming']) {
    await list.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    await audit(page, `players list: ${tab.toLowerCase()}`);
  }
  await page.getByTestId('players-search').fill('zzzz no such player');
  await audit(page, 'players list: nothing found');
  await page.getByTestId('players-search').fill('');

  // A phone: the room's section tabs.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const tab of ['Players', 'Chat', 'Feed', 'Squads']) {
    await page
      .getByRole('tablist', { name: 'Room sections' })
      .getByRole('tab', { name: tab })
      .click();
    await audit(page, `room on a phone: ${tab.toLowerCase()}`);
  }
  await page.setViewportSize({ width: 1280, height: 720 });

  // Renaming in Settings: saved, then refused.
  await page.goto('/settings');
  const card = page.getByTestId('your-name');
  await card.getByLabel('Your name in leagues').fill('Ravi K');
  await card.getByRole('button', { name: /Save/ }).click();
  await expect(card.getByRole('status')).toBeVisible();
  await audit(page, 'settings: name saved');
  expect(findings.slice(before), report()).toEqual([]);
});

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? '';

test('the admin page, every tab', async ({ page }, info) => {
  test.skip(!codes || !ADMIN_EMAIL, 'needs DEV_EMAIL_LOG and E2E_ADMIN_EMAIL');
  test.skip(info.project.name !== 'chrome', 'the checks set their own widths');
  test.setTimeout(5 * 60_000);
  const before = findings.length;
  await signInOrUp(page, ADMIN_EMAIL, 'Site Owner');
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Admin' })).toBeVisible();
  for (const tab of await page.getByRole('tab').allTextContents()) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForLoadState('networkidle');
    if (tab === 'Accounts') {
      await page.getByLabel('Email, name or account id').fill('example.test');
      await page.getByRole('button', { name: 'Search' }).click();
      await page.waitForLoadState('networkidle');
    }
    await audit(page, `admin: ${tab}`);
  }
  expect(findings.slice(before), report()).toEqual([]);
});

test('a whole season: auction, matches, the end of the season, history, retention', async ({
  page,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'the checks set their own widths');
  test.setTimeout(25 * 60_000);
  const before = findings.length;
  const run = Date.now().toString(36);
  await signUp(page, `a11y.s.${run}@example.test`, 'Nila');
  await createLeague(page, `A11y Season ${run}`, 'a11y password', 'Rajasthan Royals');
  const leagueUrl = page.url();
  await page.goto(`${leagueUrl}/room`);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await expect(page.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('chat-input').fill('Good luck, everyone');
  await page.getByTestId('chat-input').press('Enter');
  await expect(page.getByTestId('chat-message').first()).toBeVisible();
  await page
    .locator('details')
    .first()
    .evaluate((d) => {
      (d as HTMLDetailsElement).open = true;
    });
  await audit(page, 'room: a lot up for bidding');

  await expect(page.getByTestId('room-feed')).toContainText('The trade window is open', {
    timeout: 12 * 60_000,
  });
  await audit(page, 'room: trade window');
  for (const tab of ['Quick match', 'Chat', 'Trades']) {
    await openTab(page, tab);
    await audit(page, `room: trade window, ${tab}`);
  }
  await page.getByRole('button', { name: 'Start the season' }).click();
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await expect(page.getByRole('button', { name: 'Start the matches' })).toBeVisible();
  await audit(page, 'room: quick match offer');
  await page.getByRole('button', { name: 'Start the matches' }).click();
  await expect(page.getByTestId('lineup')).toBeVisible({ timeout: 90_000 });
  await audit(page, 'matches: lineup');
  await page.getByRole('button', { name: 'Play over by over' }).click({ timeout: 90_000 });
  const match = page.locator('[data-testid^="hand-"]').first();
  await expect(match).toBeVisible({ timeout: 90_000 });
  await audit(page, 'matches: the toss');
  for (const name of ['Heads', 'Bat first']) {
    const b = match.getByRole('button', { name });
    if (await b.isVisible()) await b.click();
    await page.waitForTimeout(500);
  }
  await expect(match.getByTestId('hand-picks')).toBeVisible();
  await audit(page, 'matches: hand cricket');
  await openTab(page, 'Results');
  await expect(page.getByTestId('results')).toBeVisible({ timeout: 150_000 });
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
    await audit(page, `season: ${tab}`);
  }

  await page.getByRole('button', { name: 'Simulate the rest…' }).click();
  await audit(page, 'simulate the rest: confirm');
  await page.getByRole('button', { name: 'Simulate the rest of season 1' }).click();
  await expect(page.getByRole('heading', { name: 'Season 1 is over' })).toBeVisible({
    timeout: 60_000,
  });
  await audit(page, 'season over: awards');
  for (const tab of ['Best XI', 'Table', 'Stats', 'Awards']) {
    await openTab(page, tab);
    await audit(page, `season over: ${tab}`);
  }

  const hist = await page.context().newPage();
  await hist.goto(`${leagueUrl}/history?season=1`);
  await expect(hist.getByTestId('awards')).toBeVisible();
  for (const tab of ['Awards', 'Best XI', 'Table', 'Stats', 'Squads', 'Auction', 'Matches']) {
    await openHistoryTab(hist, tab);
    await audit(hist, `history: ${tab}`);
  }
  await hist.getByRole('button', { name: 'Trophies' }).click();
  await expect(hist.getByTestId('trophy-cabinet')).toBeVisible();
  await audit(hist, 'history: trophies');
  await hist.goto(`${leagueUrl}/history?season=1&tab=MATCHES`);
  await hist.getByTestId('history-matches').getByRole('button').first().click();
  await expect(hist.getByTestId('scorecard')).toBeVisible();
  await audit(hist, 'history: scorecard');
  await hist.getByRole('tablist', { name: 'Scorecard' }).getByRole('tab').nth(1).click();
  await audit(hist, 'history: an innings');
  await hist.getByText('Ball by ball').first().click();
  await audit(hist, 'history: scorecard and ball by ball');
  const players = hist
    .getByRole('button', { name: /players/i })
    .or(hist.getByRole('tab', { name: /players/i }));
  if (await players.count()) {
    await players.first().click();
    await expect(hist.getByTestId('history-players')).toBeVisible();
    await audit(hist, 'history: players');
    const name = hist.getByTestId('history-players').getByRole('button').first();
    if (await name.count()) {
      await name.click();
      await expect(hist.getByTestId('career')).toBeVisible();
      await audit(hist, 'history: a player career');
    }
  }
  await hist.close();

  await page.getByRole('button', { name: 'Start season 2' }).click();
  await expect(page.getByRole('heading', { name: 'Season 2: retention' })).toBeVisible();
  await audit(page, 'season 2: retention');
  expect(findings.slice(before), report()).toEqual([]);
});
