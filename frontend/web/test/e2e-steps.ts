// Shared steps for the browser tests. Sign-in codes come from the development email log
// (DEV_EMAIL_LOG), like a test inbox. Accounts are throwaway example.test addresses.
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const codes = process.env.DEV_EMAIL_LOG ?? '';

const codesOf = (email: string) =>
  [
    ...readFileSync(codes, 'utf8').matchAll(
      new RegExp(`sign-in code for ${email.replace(/\./g, '\\.')}: (\\d{6})`, 'g'),
    ),
  ].map((m) => m[1] as string);

/** How many codes this address has been sent so far. */
export const codesSent = (email: string) => codesOf(email).length;

/** The newest code for this address, once more than `after` codes have been sent. */
export async function codeFor(email: string, after = 0): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const all = codesOf(email);
    if (all.length > after) return all.at(-1) as string;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no code for ${email}`);
}

/** Signs up a new person; checks that the 18+ box is required. analytics: tick the opt-in box. */
export async function signUp(page: Page, email: string, name: string, analytics = false) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await page.getByLabel('Your name in leagues').fill(name);
  await page.getByLabel(/I accept the/).check();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByRole('alert')).toContainText('18 or older');
  await page.getByLabel('I am 18 or older.').check();
  // Usage analytics are opt-in: the box starts unticked (P2-07).
  await expect(page.getByTestId('analytics-consent')).not.toBeChecked();
  if (analytics) await page.getByTestId('analytics-consent').check();
  await page.getByRole('button', { name: 'Start playing' }).click();
  await skipTour(page);
  await expect(page.getByRole('heading', { name: 'My leagues' })).toBeVisible();
  // The finished auction stays on show for 10 minutes (docs/adr/0082); the tests move on.
  await page.addLocatorHandler(toTrades(page), (b) => b.click());
}
/** Somebody new sees the tour first (docs/adr/0083). */
export const skipTour = (page: Page) => page.getByRole('button', { name: 'Skip the tour' }).click();
export const toTrades = (page: Page) =>
  page.getByRole('button', { name: 'Continue to trade window' });

export async function createLeague(
  page: Page,
  name: string,
  password: string,
  team: string,
): Promise<string> {
  await page.getByLabel('League name').fill(name);
  await page.getByLabel('Room password', { exact: true }).first().fill(password);
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  // A new league gives its creator a franchise; take the one this test wants.
  const mine = page.getByRole('listitem').filter({ hasText: team });
  await expect(mine).toBeVisible();
  if (!(await mine.getByText('You', { exact: true }).isVisible())) {
    await mine.getByRole('button', { name: 'Switch' }).click();
    await expect(mine.getByText('You', { exact: true })).toBeVisible();
  }
  return (await page.getByTestId('room-code').textContent())?.trim() as string;
}

/** Joins with a room code and password, choosing the given franchise when asked. */
export async function joinLeague(page: Page, roomCode: string, password: string, team: string) {
  const join = page
    .getByRole('region')
    .filter({ hasText: 'Join a league' })
    .or(page.locator('section', { hasText: 'Join a league' }));
  await join.getByLabel('Room code').fill(roomCode);
  await join.getByLabel('Room password').fill(password);
  await join.getByRole('button', { name: 'Join league' }).click();
  const choice = join.getByRole('radio', { name: team });
  const asked = await choice
    .waitFor({ state: 'attached', timeout: 5000 })
    .then(() => true)
    .catch(() => false); // joined straight away when only one franchise was free
  if (asked) {
    await choice.check();
    await join.getByRole('button', { name: 'Join league' }).click();
  }
}

/** Signs in with an email code; finishes sign-up the first time (for a fixed account, such as the admin). */
export async function signInOrUp(page: Page, email: string, name: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  // Count the codes this address already has (the code log outlives runs), and wait for a new one:
  // an old code from an earlier run is wrong by now.
  const sent = codesSent(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('6-digit code').fill(await codeFor(email, sent));
  await page.getByRole('button', { name: 'Sign in' }).click();
  // A new account lands on Welcome (after passing through /home); a known one on My leagues.
  const welcome = page.getByRole('heading', { name: 'Welcome' });
  await expect(welcome.or(page.getByRole('heading', { name: 'My leagues' }))).toBeVisible();
  if (await welcome.isVisible()) {
    await page.getByLabel('Your name in leagues').fill(name);
    await page.getByLabel(/I accept the/).check();
    await page.getByLabel('I am 18 or older.').check();
    await page.getByRole('button', { name: 'Start playing' }).click();
    await skipTour(page);
  }
  await expect(page.getByRole('heading', { name: 'My leagues' })).toBeVisible();
}

/** Opens a part of the room outside the auction (docs/adr/0076). */
export const openTab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Season sections' }).getByRole('tab', { name }).click();

/** Opens a tab of a season in the league's history. */
export const openHistoryTab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Season history' }).getByRole('tab', { name }).click();
