// The 3D feasibility test in a browser (ROADMAP P6-01): the demo over renders and reports its
// frame rate; two signed-in players play live deliveries through the server with 150 ms of
// artificial lag; the batter's page is closed in flight (a forced disconnect) and he rejoins.
// Needs the server with DEV_SPIKE=1. Throwaway example.test accounts.
import { expect, test } from '@playwright/test';
import { codes, signUp } from '../test/e2e-steps';

test('the demo over renders the stadium and reports the frame rate', async ({ page }, info) => {
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(120_000);
  await page.goto('/spike');
  await expect(page.getByTestId('spike-setup')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByTestId('spike-play')).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  // Swing at each ball when it comes.
  for (let ball = 1; ball <= 6; ball++) {
    await expect(page.getByTestId('spike-status')).toContainText('time your shot', {
      timeout: 15_000,
    });
    await page.waitForTimeout(450);
    await page.getByTestId('spike-swing').dispatchEvent('pointerdown');
    await expect(page.getByTestId('spike-result')).toContainText(`Ball ${ball}:`, {
      timeout: 15_000,
    });
  }
  await expect(page.getByTestId('spike-score')).toContainText('(6 balls)');
  const report = page.getByTestId('spike-report');
  await expect(report).toBeVisible({ timeout: 15_000 });
  await expect(report).toContainText(/Average \d+(\.\d)? fps/);
  await page.screenshot({ path: test.info().outputPath('demo-over.png') });
});

test('two players, 150 ms lag, a forced disconnect', async ({ browser, baseURL }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(180_000);
  const run = Date.now().toString(36);
  const room = `p6-${run}`;
  const ctx = async () => (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  const bat = await ctx();
  const bowl = await ctx();
  await signUp(bat, `spike.bat.${run}@example.test`, 'Kiran');
  await signUp(bowl, `spike.bowl.${run}@example.test`, 'Meera');
  const enter = async (p: typeof bat, role: string) => {
    await p.goto('/spike');
    await p.getByLabel(role).check();
    await p.getByLabel('Test room (both players use the same name)').fill(room);
    await p.getByLabel('Artificial lag (round trip)').selectOption('150');
    await p.getByRole('button', { name: 'Start' }).click();
    await expect(p.getByTestId('spike-play')).toBeVisible();
  };
  await enter(bowl, 'Bowler (a friend bats)');
  await enter(bat, 'Batter (a friend bowls)');
  await expect(bat.getByTestId('spike-status')).toContainText('round trip');

  // Balls are counted from the score: on a slow machine the AI may already have bowled one when
  // the bowler took longer than his 10 seconds.
  const balls = async (p: typeof bat) =>
    Number(
      /\((\d+) balls\)/.exec((await p.getByTestId('spike-score').textContent()) ?? '')?.[1] ?? 0,
    );

  // Meera taps a full length outside off stump and bowls; Kiran swings.
  await expect(bowl.getByTestId('spike-bowl')).toBeEnabled({ timeout: 15_000 });
  const map = bowl.getByTestId('spike-pitch-map');
  const box = await map.boundingBox();
  if (!box) throw new Error('no pitch map');
  await map.click({ position: { x: box.width * 0.6, y: box.height * 0.4 } });
  await expect(map).toContainText('5 m, 24 cm');
  const n0 = await balls(bowl);
  await bowl.getByTestId('spike-bowl').click();
  await expect(bat.getByTestId('spike-status')).toContainText('time your shot');
  await bat.waitForTimeout(450);
  await bat.keyboard.press('Space');
  for (const p of [bat, bowl])
    await expect(p.getByTestId('spike-result')).toContainText(`Ball ${n0 + 1}:`, {
      timeout: 15_000,
    });

  // Kiran's page closes while the next ball is in the air. The ball is left alone.
  await expect(bowl.getByTestId('spike-bowl')).toBeEnabled({ timeout: 15_000 });
  const n1 = await balls(bowl);
  await bowl.getByTestId('spike-bowl').click();
  await expect(bat.getByTestId('spike-status')).toContainText('time your shot');
  const batContext = bat.context();
  await bat.close();
  await expect(bowl.getByTestId('spike-result')).toContainText(`Ball ${n1 + 1}: MISSED`, {
    timeout: 15_000,
  });
  await expect(bowl.getByTestId('spike-score')).toContainText(`(${n1 + 1} balls)`);

  // He comes back on a new page (still signed in) and rejoins: same score, play goes on.
  const back = await batContext.newPage();
  await enter(back, 'Batter (a friend bowls)');
  await expect(back.getByTestId('spike-score')).toContainText(`(${n1 + 1} balls)`);
  await expect(bowl.getByTestId('spike-bowl')).toBeEnabled({ timeout: 15_000 });
  await bowl.getByTestId('spike-bowl').click();
  await expect(back.getByTestId('spike-result')).toContainText(`Ball ${n1 + 2}:`, {
    timeout: 15_000,
  });
});
