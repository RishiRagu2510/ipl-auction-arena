// One owner plays a hand cricket match to its end and presses Next match: the result is saved and
// the next matchday's lineup opens. Throwaway example.test account. Uses short steps
// (DEV_LINEUP_MS, DEV_READY_MS of about 15 to 20 seconds) so a matchday comes round quickly.
import { expect, test } from '@playwright/test';
import { audit } from '../test/a11y';
import { codes, signUp } from '../test/e2e-steps';

test('hand cricket: play a match, then Next match opens the next matchday', async ({
  page,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(400_000);
  // Counts the crowd's cheers (sound.ts): one with every landmark said while the sound is on.
  await page.addInitScript(() => {
    const w = window as unknown as { cheers: number };
    w.cheers = 0;
    const make = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      w.cheers++;
      return make.call(this);
    };
  });
  const run = Date.now().toString(36);
  await signUp(page, `hand.${run}@example.test`, 'Hand');
  await page.getByLabel('League name').fill(`Hand ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('hand password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  await page.getByRole('button', { name: 'Start the season' }).click({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await page.getByRole('button', { name: 'Start the matches' }).click();
  await page.getByRole('button', { name: 'Play over by over' }).click({ timeout: 120_000 });
  const step = page.getByTestId('matches-step');
  await expect(step).toContainText('being played');
  const day = Number(/Matchday (\d+)/.exec((await step.textContent()) ?? '')?.[1]);
  const next = page.getByRole('button', { name: 'Next match' });
  await page.getByRole('button', { name: 'Sound off' }).click();
  const said = new Set<string>();
  const press = (name: string) => page.getByRole('button', { name, exact: true });
  let [reordered, swapped] = [false, false];
  const shots = { danger: false, dropped: false };
  const myTeam = page.getByTestId('hand-team');
  // The end-of-over box may come up at any moment.
  await page.addLocatorHandler(press('Continue'), (b) => b.click());
  for (let i = 0; i < 2000 && !(await next.isVisible()); i++) {
    for (const b of [press('Continue'), press('Heads'), press('Bat first')])
      if (await b.isVisible()) await b.click({ timeout: 2000 }).catch(() => {});
    const mark = page.getByTestId('landmark');
    if (await mark.isVisible())
      said.add((await mark.textContent({ timeout: 200 }).catch(() => '')) ?? '');
    // My team (docs/adr/0081): send a batter in earlier, and bring on the Impact Player.
    const earlier = myTeam.getByRole('button', { name: / in earlier$/ });
    if (!reordered && i > 6 && (await press('My team').isVisible())) {
      await press('My team').click();
      const names = myTeam.getByRole('listitem');
      if ((await names.count()) > 2) {
        const third = (await names.nth(2).textContent()) ?? '';
        await earlier.nth(2).click();
        await expect(names.nth(1)).toHaveText(third);
        await page.screenshot({ path: info.outputPath('my-team.png'), fullPage: true });
        await audit(page, 'hand cricket: my team');
        reordered = true;
      }
      await press('Live').click();
    }
    const bring = press('Bring on your Impact Player');
    if (reordered && !swapped && (await bring.isVisible())) {
      await bring.click();
      await myTeam.getByLabel('Bring on', { exact: true }).selectOption({ index: 1 });
      await myTeam.getByLabel('In place of', { exact: true }).selectOption({ index: 1 });
      await page.screenshot({ path: info.outputPath('impact.png'), fullPage: true });
      await myTeam.getByRole('button', { name: / for / }).click();
      await expect(page.getByTestId('impact-text')).toContainText('came on for');
      swapped = true;
      await press('Live').click();
    }
    // A star to bowl, so that there is a danger ball.
    const starBowler = page.getByRole('button', { name: /one danger ball/ }).first();
    if (!shots.danger && (await starBowler.isVisible()))
      await starBowler.click({ timeout: 2000 }).catch(() => {});
    const dangerBall = page.getByRole('button', { name: /Danger ball/ });
    // Not switched off again before the number is picked.
    if (
      (await dangerBall.isEnabled({ timeout: 50 }).catch(() => false)) &&
      (await dangerBall.getAttribute('aria-pressed', { timeout: 200 }).catch(() => '')) === 'false'
    ) {
      await dangerBall.click({ timeout: 2000 }).catch(() => {});
      if (!shots.danger && (await dangerBall.isVisible())) {
        await page.screenshot({ path: info.outputPath('danger.png'), fullPage: true });
        await audit(page, 'hand cricket: danger ball');
        shots.danger = true;
      }
    }
    const starred = page.getByTestId('star-line');
    if (!shots.dropped && (await starred.getByText('Dropped!').isVisible())) {
      await page.screenshot({ path: info.outputPath('dropped.png'), fullPage: true });
      shots.dropped = true;
    }
    const pick = page.getByTestId('hand-picks').locator('button:enabled');
    const n = await pick.count();
    if (n)
      await pick
        .nth(i % n)
        .click({ timeout: 2000 })
        .catch(() => {});
  }
  expect([reordered, swapped, shots.danger]).toEqual([true, true, true]);
  info.annotations.push({ type: 'stars', description: JSON.stringify(shots) });
  await expect(next).toHaveCount(1);
  info.annotations.push({ type: 'landmarks', description: [...said].join(' ') });
  await page.waitForTimeout(1500); // the last cheer follows its ball
  const cheers = await page.evaluate(() => (window as unknown as { cheers: number }).cheers);
  expect(cheers).toBeGreaterThanOrEqual([...said].filter(Boolean).length);
  await expect(page.getByText('The match is over.')).toBeVisible();
  await expect(page.getByTestId('share')).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/\?text=.*won%20by|tied/,
  );
  await page.screenshot({ path: info.outputPath('over.png'), fullPage: true });
  await next.click();
  await expect(next).toHaveCount(0);
  // The next matchday, or the one after when my team rests (bots' matchdays are played at once).
  await expect
    .poll(async () => Number(/Matchday (\d+)/.exec((await step.textContent()) ?? '')?.[1]))
    .toBeGreaterThan(day);
  await expect(page.getByTestId('results')).toContainText(`Day ${day}`);
  await page.screenshot({ path: info.outputPath('next.png'), fullPage: true });
});
