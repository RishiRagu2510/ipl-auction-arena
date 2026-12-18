// P1-11 "done when": the whole path from sign-up to entering a room works in a browser. Two people:
// one signs up and creates a league; the other signs up, joins with the room code and password
// (choosing a free franchise), and both enter the live room. Throwaway example.test accounts.
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const codes = process.env.DEV_EMAIL_LOG ?? '';
const run = Date.now().toString(36);

async function codeFor(email: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const m = [
      ...readFileSync(codes, 'utf8').matchAll(
        new RegExp(`sign-in code for ${email.replace('.', '\\.')}: (\\d{6})`, 'g'),
      ),
    ].at(-1);
    if (m) return m[1] as string;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no code for ${email}`);
}

async function signUp(page: Page, email: string, name: string) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await page.getByLabel('Your name in leagues').fill(name);
  // The 18+ box is required: the server refuses without it.
  await page.getByLabel(/I accept the/).check();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByRole('alert')).toContainText('18 or older');
  await page.getByLabel('I am 18 or older.').check();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByRole('heading', { name: 'My leagues' })).toBeVisible();
}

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

  for (const p of [a, b]) {
    await p.getByRole('link', { name: 'Enter the room' }).click();
    await expect(p.getByTestId('room-status')).toHaveText('Live');
    await expect(p.getByRole('table')).toContainText('₹120 Cr');
  }
  // The creator starts the auction; both see the first player come up, live.
  await a.getByRole('button', { name: 'Start the auction' }).click();
  for (const p of [a, b])
    await expect(p.getByTestId('room-feed')).toContainText('Up next:', { timeout: 10_000 });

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
