// P1-11 "done when": the whole path from sign-up to entering a room works in a browser. Two people:
// one signs up and creates a league; the other signs up, joins with the room code and password
// (choosing a free franchise), and both enter the live room. Throwaway example.test accounts.
import { expect, test } from '@playwright/test';
import { codes, signUp } from '../test/e2e-steps';

const run = Date.now().toString(36);

test('sign up, create a league, a friend joins, both enter the live room', async ({
  browser,
  baseURL,
}) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  const a = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  const b = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();

  await signUp(a, `creator.${run}@example.test`, 'Asha');
  await a.getByLabel('League name').fill('Friday Night League');
  await a.getByLabel('Room password', { exact: true }).first().fill('friday password');
  await a.getByRole('radio', { name: 'Mumbai Indians' }).check();
  await a.getByRole('button', { name: 'Create league' }).click();
  await expect(a.getByRole('heading', { name: 'Friday Night League' })).toBeVisible();
  const roomCode = (await a.getByTestId('room-code').textContent())?.trim() as string;
  expect(roomCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  await expect(a.getByRole('listitem').filter({ hasText: 'Mumbai Indians' })).toContainText(
    'AshaYou',
  );

  await signUp(b, `friend.${run}@example.test`, 'Ravi');
  const join = b
    .getByRole('region')
    .filter({ hasText: 'Join a league' })
    .or(b.locator('section', { hasText: 'Join a league' }));
  await join.getByLabel('Room code').fill(roomCode.toLowerCase());
  await join.getByLabel('Room password').fill('friday password');
  await join.getByRole('button', { name: 'Join league' }).click();
  await expect(b.getByText('Several franchises are free. Pick one.')).toBeVisible();
  await expect(join.getByRole('radio', { name: 'Mumbai Indians' })).toHaveCount(0); // taken by Asha
  await join.getByRole('radio', { name: 'Chennai Super Kings' }).check();
  await join.getByRole('button', { name: 'Join league' }).click();
  await expect(b.getByRole('heading', { name: 'Friday Night League' })).toBeVisible();
  await expect(b.getByRole('listitem').filter({ hasText: 'Chennai Super Kings' })).toContainText(
    'RaviYou',
  );
  await expect(b.getByRole('listitem').filter({ hasText: 'Mumbai Indians' })).toContainText('Asha');

  // P3-01: the creator changes the cycle (a mega auction every 2 seasons); members see it.
  await a.reload();
  const mega = a.getByLabel('Mega auction every (seasons)');
  await mega.fill('11');
  await a.getByRole('button', { name: 'Save settings' }).click();
  await expect(a.getByRole('alert').filter({ hasText: '2 to 10 seasons' })).toBeVisible();
  await mega.fill('2');
  await a.getByRole('button', { name: 'Save settings' }).click();
  await expect(a.getByText('Settings saved. They apply from the next season.')).toBeVisible();
  await expect(a.getByText('season 2 mini, season 3 mega, season 4 mini')).toBeVisible();
  await b.reload();
  await expect(b.getByTestId('settings')).toContainText('Mega auction every 2 seasons');

  // P3-03: the creator schedules a session (in her time zone); Ravi sees it; reminders can be
  // switched off in Settings; the creator cancels it.
  const when = await a.evaluate(() => {
    const d = new Date(Date.now() + 2 * 24 * 60 * 60_000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T20:30`;
  });
  await a.getByLabel('Date and time').fill(when);
  await a.getByLabel('Note (optional)').fill('Season 2 retention and mini auction');
  await a.getByRole('button', { name: 'Schedule' }).click();
  await expect(a.getByTestId('sessions')).toContainText('Season 2 retention and mini auction');
  await expect(a.getByTestId('sessions')).toContainText(/(20|08):30/); // 24-hour or 12-hour locale
  await b.reload();
  await expect(b.getByTestId('sessions')).toContainText(/in [23] days/);
  await expect(b.getByTestId('sessions')).toContainText('Season 2 retention and mini auction');
  await expect(b.getByRole('button', { name: 'Cancel session' })).toHaveCount(0);
  await b.getByRole('link', { name: 'Settings' }).first().click(); // the header link
  const emailSwitch = b.getByLabel('Email me 24 hours and 15 minutes before');
  await expect(emailSwitch).toBeChecked();
  await emailSwitch.uncheck();
  await expect(emailSwitch).not.toBeChecked();
  await b.reload();
  await expect(b.getByLabel('Email me 24 hours and 15 minutes before')).not.toBeChecked();
  await b.goBack();
  await a.getByRole('button', { name: 'Cancel session' }).click();
  await expect(a.getByText('No sessions scheduled.')).toBeVisible();

  // P4-01: season 1's Table A and Table B and its 20 fixtures were drawn with the league.
  await a.getByRole('link', { name: 'Season history' }).click();
  await expect(a.getByTestId('history-tables')).toContainText('Table A');
  await expect(a.getByTestId('history-tables').locator('li')).toHaveCount(10);
  await expect(a.getByTestId('history-fixtures')).toContainText('Matchday 5');
  await expect(a.getByTestId('history-fixtures')).toContainText('Match 20');
  await a.goBack();

  for (const p of [a, b]) {
    await p.getByRole('link', { name: 'Enter the room' }).click();
    await expect(p.getByTestId('room-status')).toHaveText('Live');
    for (const id of [1, 6]) await expect(p.getByTestId(`purse-${id}`)).toHaveText('₹120 Cr');
  }
  // The creator starts the auction; both see the first player come up, live, and a Bid button.
  await a.getByRole('button', { name: 'Start the auction' }).click();
  for (const p of [a, b])
    await expect(p.getByTestId('room-feed')).toContainText('Now:', { timeout: 10_000 });

  // Opening the same room in a second tab moves the seat there.
  const a2 = await a.context().newPage();
  await a2.goto(a.url());
  await expect(a2.getByTestId('room-status')).toHaveText('Live');
  await expect(a.getByTestId('room-status')).toHaveText(
    'This room is open in another tab or device.',
  );
});

test('the app is installable: manifest, icons and an offline shell', async ({ page }) => {
  await page.goto('/sign-in');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({
    name: 'Auction Arena',
    display: 'standalone',
    start_url: '/home',
  });
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).status()).toBe(200);
  await expect
    .poll(
      () =>
        page.evaluate(
          async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? 'none',
        ),
      { timeout: 15_000 },
    )
    .toBe('activated');
});
