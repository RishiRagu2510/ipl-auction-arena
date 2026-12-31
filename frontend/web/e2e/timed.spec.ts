// The timing match on trial (docs/adr/0086): a whole match against the computer, on a phone and a wide
// screen, bowling with the meter and batting with the keys and buttons. Throwaway example.test account.
import { expect, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, openTab, signUp } from '../test/e2e-steps';

test('two overs a side, batting and bowling with timing', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(840_000);
  const before = findings.length;
  const look = async (what: string) => {
    for (const [size, width, height] of [
      ['wide', 1200, 900],
      ['phone', 375, 740],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(900);
      await page.screenshot({ path: info.outputPath(`${what}-${size}.png`) });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
  };
  await signUp(page, `timed.${Date.now().toString(36)}@example.test`, 'Asha');
  await page.getByLabel('League name').fill('Timing');
  await page.getByLabel('Room password', { exact: true }).first().fill('timing password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  await expect(page.getByTestId('quick')).toBeAttached({ timeout: 40_000 });
  await openTab(page, 'Quick match');
  await page.getByRole('button', { name: 'Try it' }).click();
  await look('menu');
  const box = page.getByTestId('timed');
  await box.getByRole('button', { name: 'Bowl first' }).click();
  await box.getByRole('button', { name: 'Start bowling' }).click({ timeout: 60_000 });
  await look('bowling');
  // The picture and the button to press fit on a phone's screen together.
  await expect(box.getByRole('button', { name: 'Bowl', exact: true })).toBeInViewport({ ratio: 1 });
  await expect(box.locator('canvas')).toHaveAttribute('data-ground', 'READY');
  await audit(page, 'timed bowling');

  // The picture turns under the hand, and the page stays as it was.
  const picture = box.locator('canvas');
  const before360 = await picture.screenshot();
  await page.mouse.move(180, 330);
  await page.mouse.down();
  await page.mouse.move(60, 300, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('turned-phone.png') });
  expect((await picture.screenshot()).equals(before360)).toBe(false);
  await expect(box.getByRole('button', { name: 'Bowl', exact: true })).toBeEnabled();

  // The whole ground from above, everybody named; the match waits meanwhile.
  await box.getByRole('button', { name: 'Whole ground' }).click();
  await expect(page.getByText('All 11 in the field.')).toBeVisible();
  await expect(box.getByRole('button', { name: 'Bowl', exact: true })).toBeHidden();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('ground-phone.png') });
  await audit(page, 'whole ground');
  await page.keyboard.press('g');
  await expect(box.getByRole('button', { name: 'Bowl', exact: true })).toBeEnabled();

  const kinds = ['Yorker', 'Spin', 'Slower', 'Fast'];
  const start = box.getByRole('button', { name: 'Start batting' });
  const go = box.getByRole('button', { name: 'Bowl', exact: true });
  let balls = 0;
  for (; balls < 30; balls++) {
    await expect(start.or(go.and(page.locator(':enabled')))).toBeVisible({ timeout: 15_000 });
    if (await start.isVisible()) break;
    await box.getByRole('button', { name: kinds[balls % 4] ?? 'Fast' }).click();
    await go.click();
    await page.waitForTimeout(350);
    if (balls === 0) await look('meter');
    if (balls % 2) await page.keyboard.press('Space');
    else await box.getByRole('button', { name: 'Stop on green' }).click();
    await expect(page.getByTestId('timed-line')).not.toBeEmpty({ timeout: 10_000 });
    // Every other ball, on without waiting for the end of the picture.
    if (balls % 2) {
      await page.waitForTimeout(500);
      await box
        .getByRole('button', { name: 'Skip' })
        .click({ timeout: 2000 })
        .catch(() => {});
    }
  }
  expect(balls).toBeGreaterThanOrEqual(3);
  await start.click();
  const result = page.getByTestId('timed-result');
  const hit = box.getByRole('button', { name: 'Hit right' });
  await expect(hit).toBeVisible();
  await page.keyboard.press('b');
  await expect(box.getByRole('button', { name: 'Behind' })).toHaveAttribute('aria-pressed', 'true');
  for (let i = 0; i < 40 && !(await result.isVisible()); i++) {
    // The line is empty from the run-up to the bat: long, on a slow machine.
    await expect(page.getByTestId('timed-line').or(result).first()).toBeVisible({
      timeout: 20_000,
    });
    await page.waitForTimeout(i === 0 ? 1900 : 900);
    if (i === 0) {
      await page.screenshot({ path: info.outputPath('batting-phone.png') });
      await page.setViewportSize({ width: 1200, height: 700 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: info.outputPath('batting-wide.png') });
      // Tap the key all the time: one of them lands while the ball is in the air.
      await page.evaluate(() => {
        setInterval(
          () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })),
          90,
        );
      });
      await expect(page.getByTestId('timed-line')).toHaveText(
        /timing|Too early|Too late|Missed it/,
        { timeout: 60_000 },
      );
      await audit(page, 'timed batting');
    }
    await hit.click({ timeout: 300 }).catch(() => {});
  }
  await expect(result).toHaveText(/You won!|The computer won\.|A tie!/, { timeout: 90_000 });
  await look('result');
  await box.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('quick').getByLabel('Play against')).toBeVisible();
  expect(findings.slice(before), report()).toEqual([]);
});
