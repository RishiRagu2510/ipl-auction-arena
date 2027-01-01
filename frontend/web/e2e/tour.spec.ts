// The pointer tour for somebody new (docs/adr/0084), on the real screens from the first page into a live
// auction, and the tour in pictures on How to play. Throwaway example.test account.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { axe } from '../test/a11y';
import { codeFor, codes } from '../test/e2e-steps';

const boxOf = async (l: Locator) => (await l.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
async function apart(a: Locator, b: Locator) {
  const [p, q] = [await boxOf(a), await boxOf(b)];
  return (
    p.x >= q.x + q.width || q.x >= p.x + p.width || p.y >= q.y + q.height || q.y >= p.y + p.height
  );
}

for (const size of [
  { width: 1280, height: 800 },
  { width: 375, height: 700 },
]) {
  test(`a new person is shown around the real screens, ${size.width} wide`, async ({
    page,
  }, info) => {
    test.skip(!codes, 'needs DEV_EMAIL_LOG');
    test.skip(info.project.name !== 'chrome', 'one browser is enough');
    test.setTimeout(300_000);
    await page.setViewportSize(size);
    const run = `${Date.now().toString(36)}${size.width}`;
    const email = `tour.${run}@example.test`;
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.getByLabel('6-digit code').fill(await codeFor(email));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('Your name in leagues').fill('Tour');
    await page.getByLabel(/I accept the/).check();
    await page.getByLabel('I am 18 or older.').check();
    await page.getByRole('button', { name: 'Start playing' }).click();

    const guide = page.getByTestId('guide');
    const next = guide.getByRole('button', { name: /^(Next|Got it)$/ });
    const step = async (title: string, shot: string) => {
      await expect(guide).toContainText(title, { timeout: 40_000 });
      await expect(guide).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: info.outputPath(`${shot}.png`) });
      expect(await axe(page, `guide: ${title}`)).toEqual([]);
    };
    await step('Start here', '1-create');
    await next.click();
    await step('Or join a friend', '2-join');
    await page.reload(); // in the middle: this screen begins again
    await expect(guide).toContainText('Start here');
    // The page stays usable: the league is made while the tour is open, and the tour follows.
    await page.getByLabel('League name').fill(`Tour ${run}`);
    await page.getByLabel('Room password', { exact: true }).first().fill('tour password');
    await page.getByRole('button', { name: 'Create league' }).click();
    await step('Invite your friends', '3-invite');
    await next.click();
    await step('Pick your team', '4-teams');
    await next.click();
    await step('Go in', '5-enter');
    await page.getByRole('link', { name: 'Enter the room' }).click();
    await step('Start when all are here', '6-start');
    await page.getByRole('button', { name: 'Start the auction' }).click();
    for (const [title, shot] of [
      ['Press to bid', '7-bid'],
      ['Ask the coach', '8-coach'],
      ['Watch every purse', '9-squads'],
      ['In a hurry?', '10-skip'],
    ] as const) {
      await step(title, shot);
      // Neither Bid button (a phone has one in a bar at the bottom too) is ever covered.
      for (const b of await page.locator('[data-guide="bid"], [data-guide="bid-bar"]').all())
        if (await b.isVisible()) expect(await apart(guide, b), title).toBe(true);
      if (title === 'Press to bid' && size.width > 1000)
        for (const x of ['lot-player', 'lot-price'])
          expect(await apart(guide, page.getByTestId(x))).toBe(true);
      await next.click();
    }
    await expect(guide).toHaveCount(0);
    await page.getByRole('button', { name: 'Skip to tournament' }).click();
    await page
      .getByTestId('skip-confirm')
      .getByRole('button', { name: 'Skip to the tournament' })
      .click();
    await page.getByRole('button', { name: 'Continue to trade window' }).click({ timeout: 40_000 });
    await step('Swap players', '11-trades');
    await next.click();
    await step('Then start the season', '12-start-season');
    await page.getByRole('button', { name: 'Start the season' }).click();
    await page.getByRole('button', { name: 'Yes, start the season' }).click();
    await step('Start the matches', '13-matches');
    await next.click();
    await step('The whole season is here', '14-tabs');
    await next.click();
    await page.getByRole('button', { name: 'Start the matches' }).click();
    // Doing the thing itself moves the tour on; a day without my team has no lineup to pick.
    await expect(guide).toContainText('Pick your eleven', { timeout: 60_000 });
    await step('Pick your eleven', '15-lineup');
    await next.click();
    await step('Save it', '16-save');
    await next.click();
    await step('Play it yourself', '17-ready');
    await page.getByRole('button', { name: 'Play hand cricket' }).click({ timeout: 40_000 });
    await page.getByRole('button', { name: 'Heads' }).click({ timeout: 40_000 });
    const bat = page.getByRole('button', { name: 'Bat first' });
    await expect(bat.or(page.getByTestId('hand-picks'))).toBeVisible();
    if (await bat.isVisible()) await bat.click();
    await step('Pick a number', '18-picks');
    await next.click();
    await step('Change your team', '19-my-team');
    expect(await apart(guide, page.getByTestId('hand-picks'))).toBe(true);
    await guide.getByRole('button', { name: 'Skip the tour' }).click();
    await expect(guide).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('hand-picks')).toBeVisible();
    await page.waitForTimeout(2000);
    await expect(guide).toHaveCount(0);

    // Again, from How to play; and the game in pictures.
    await page.goto('/how-to-play');
    await pictures(page);
    await page.getByRole('button', { name: 'Show me around the screens' }).click();
    await expect(guide).toContainText('Start here');
  });
}

async function pictures(page: Page) {
  const tour = page.getByTestId('tour');
  await page.getByRole('button', { name: 'The game in 6 pictures' }).click();
  for (let i = 1; i <= 6; i++) {
    await expect(tour).toContainText(`Step ${i} of 6`);
    await page.waitForTimeout(100);
    expect(await axe(page, `tour: step ${i}`)).toEqual([]);
    if (i < 6) await page.keyboard.press(i % 2 ? 'ArrowRight' : 'Enter');
  }
  await tour.getByRole('button', { name: 'Back' }).click();
  await expect(tour).toContainText('Step 5 of 6');
  await page.keyboard.press('Escape');
  await expect(tour).toHaveCount(0);
}
