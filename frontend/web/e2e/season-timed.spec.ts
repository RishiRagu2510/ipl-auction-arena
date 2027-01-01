// A match of the season in 3D (docs/adr/0110): against the computer, closed and opened again in the middle, played to
// its end and in the results; and between two owners, each his own half of every ball. Throwaway example.test
// accounts. Needs short steps (DEV_LINEUP_MS and DEV_READY_MS of about 20 to 40 seconds).
import { expect, type Page, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, joinLeague, signUp } from '../test/e2e-steps';

/** A new league whose season has begun; its address. */
async function season(page: Page, label: string): Promise<{ league: string; code: string }> {
  const run = Date.now().toString(36);
  await signUp(page, `${label}.${run}@example.test`, 'Asha');
  await page.getByLabel('League name').fill(`${label} ${run}`);
  await page.getByLabel('Room password', { exact: true }).first().fill('three password');
  await page.getByRole('button', { name: 'Create league' }).click();
  await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
  const league = page.url();
  const code = ((await page.getByTestId('room-code').textContent()) ?? '').trim();
  await page.goto(`${league}/room`);
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await page.getByRole('button', { name: 'Skip to tournament' }).click();
  await page
    .getByTestId('skip-confirm')
    .getByRole('button', { name: 'Skip to the tournament' })
    .click();
  await page.getByRole('button', { name: 'Start the season' }).click({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Yes, start the season' }).click();
  await page.getByRole('button', { name: 'Start the matches' }).click();
  return { league, code };
}
const box = (p: Page) => p.getByTestId('timed');
const pad = (p: Page) => box(p).getByTestId('bowl-pad');
const line = (p: Page) => p.getByTestId('timed-line');
/** Bowls by the keys: the first dial goes, and each Space stops one. */
async function bowl(p: Page) {
  await expect(pad(p)).toBeVisible({ timeout: 90_000 });
  // A new over: the first who may bowl it.
  const cards = p.getByTestId('pick-player');
  await p.waitForTimeout(300);
  if (await cards.isVisible())
    await cards
      .getByRole('listitem')
      .getByRole('button')
      .and(p.locator(':enabled'))
      .first()
      .click();
  await box(p)
    .getByRole('group', { name: 'Ball', exact: true })
    .getByRole('button')
    .first()
    .click();
  await pad(p).focus();
  await p.keyboard.press('Enter');
  for (let i = 0; i < 2 && (await pad(p).isVisible()); i++) {
    await p.waitForTimeout(600);
    if (
      /Swipe up to set/.test(
        (await pad(p)
          .textContent()
          .catch(() => '')) ?? '',
      )
    )
      await p.keyboard.press(' ');
  }
}
/** The ball is over: the next one is on its way, or to be bowled. */
const seen = (p: Page) =>
  expect
    .poll(
      async () =>
        (await pad(p).isVisible()) ||
        (await line(p).textContent()) === '' ||
        (await p.getByText('chooses the ball').isVisible()),
      {
        timeout: 60_000,
      },
    )
    .toBe(true);
/** Swings all the time: one of them comes while the ball is in the air. */
const swing = (p: Page) =>
  p.evaluate(() => {
    const w = window as unknown as { swings?: number };
    w.swings ??= window.setInterval(
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })),
      120,
    );
  });

test('a match of the season in 3D against the computer', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(840_000);
  const before = findings.length;
  await page.setViewportSize({ width: 375, height: 740 });
  await season(page, 'solo3d');
  const choose = page.getByRole('button', { name: 'Play in 3D' });
  await expect(choose).toBeVisible({ timeout: 120_000 });
  await audit(page, 'how to play the match');
  await page.screenshot({ path: info.outputPath('ready.png'), fullPage: true });
  const view = page.waitForResponse((r) => /\/timed\/\d+$/.test(r.url()) && r.ok());
  await choose.click();
  const url = new URL((await view).url()).pathname;
  const card = page.getByTestId(/^timed-card-/);
  await page.screenshot({ path: info.outputPath('card.png'), fullPage: true });
  await card.getByRole('button', { name: 'Open the match' }).click();
  const toss = page.getByTestId('timed-toss');
  const start = box(page).getByRole('button', { name: /^Start (batting|bowling)$/ });
  await expect(toss.getByRole('button', { name: 'Bowl' }).or(start)).toBeVisible({
    timeout: 60_000,
  });
  if (await toss.isVisible()) {
    await audit(page, 'toss');
    await page.screenshot({ path: info.outputPath('toss.png') });
    await toss.getByRole('button', { name: 'Bowl' }).click();
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('begin.png') });
  await start.click({ timeout: 60_000 });
  const state = () =>
    page.evaluate(async (u) => (await fetch(u)).json(), url) as Promise<{
      status: string;
      myTurn: string | null;
      played: unknown[];
      innings: { runs: number; balls: number }[];
    }>;
  const bowls = (await state()).myTurn === 'BOWL';
  for (let n = 1; n <= 2; n++) {
    if (bowls) await bowl(page);
    else await swing(page);
    await expect(line(page)).not.toBeEmpty({ timeout: 90_000 });
    await expect.poll(async () => (await state()).played.length).toBeGreaterThanOrEqual(n);
    await page.screenshot({ path: info.outputPath(`ball-${n}.png`) });
    await seen(page);
  }
  // Out of it, and in again: on from the same score.
  await box(page).getByRole('button', { name: 'Exit' }).click();
  const then = await state();
  await card.getByRole('button', { name: 'Go on with the match' }).click();
  await expect(box(page).getByTestId('score-runs')).toContainText(`${then.innings.at(-1)?.runs}-`, {
    timeout: 60_000,
  });
  await box(page).getByRole('button', { name: 'Exit' }).click();
  // The rest is played straight to the server, but for the last balls.
  const left = await page.evaluate(async (u) => {
    for (let n = 0; n < 400; n++) {
      const v = await (await fetch(u)).json();
      const [one, two] = v.innings;
      const near = two && (one.runs + 1 - two.runs <= 7 || two.balls >= 28 || two.wickets >= 9);
      if (v.status === 'DONE' || near) return v.status;
      const part =
        v.myTurn === 'BAT'
          ? { bat: { shot: 'BLOCK', way: 'RIGHT', deltaMs: 0 } }
          : { bowl: { kind: 'SPIN', length: 'GOOD', at: { x: 5, len: 600 }, kph: 84, much: 100 } };
      await fetch(`${u}/move`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ball: v.played.length, ...part, review: false }),
      });
    }
    return 'NEVER';
  }, url);
  expect(left).toBe('PLAYING');
  {
    await card.getByRole('button', { name: 'Go on with the match' }).click();
    await start.click({ timeout: 60_000 });
    const result = page.getByTestId('timed-result');
    for (let i = 0; i < 20 && !(await result.isVisible()); i++) {
      await expect(pad(page).or(result).or(box(page).getByTestId('swipe-hint'))).toBeVisible({
        timeout: 90_000,
      });
      if (await pad(page).isVisible()) await bowl(page);
      else await swing(page);
      await expect(line(page).getByText(/./).or(result).first()).toBeVisible({ timeout: 90_000 });
      await page.waitForTimeout(3000);
    }
    await expect(result).toHaveText(/won/, { timeout: 90_000 });
    await expect(box(page).getByText('Saved. It counts in the table.')).toBeVisible();
    await page.screenshot({ path: info.outputPath('result.png') });
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: info.outputPath('result-wide.png') });
    await page.setViewportSize({ width: 375, height: 740 });
    await audit(page, 'result of a 3D match');
    await box(page).getByRole('button', { name: 'Close' }).click();
  }
  // In the results, and the season goes on.
  const [, seasonId, matchNo] = /seasons\/([^/]+)\/timed\/(\d+)/.exec(url) ?? [];
  const results = () =>
    page.evaluate(
      async (id) => (await (await fetch(`/api/seasons/${id}/matches`)).json()).results,
      seasonId,
    ) as Promise<{ matchNo: number; overs?: number }[]>;
  await expect
    .poll(async () => (await results()).find((r) => r.matchNo === Number(matchNo))?.overs)
    .toBe(5);
  expect(findings.slice(before), report()).toEqual([]);
});

test('two owners play each other in 3D', async ({ page, browser }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(840_000);
  const friend = await (await browser.newContext()).newPage();
  const { league, code } = await season(page, 'duo3d');
  const meet = page.getByText(/^You play .* \((home|away)\)\.$/);
  await expect(meet).toBeVisible({ timeout: 30_000 });
  const rival = /^You play (.*) \(/.exec((await meet.textContent()) ?? '')?.[1] as string;
  await signUp(friend, `duo3d.b.${Date.now().toString(36)}@example.test`, 'Bala');
  await joinLeague(friend, code, 'three password', rival);
  await expect(friend).toHaveURL(/\/league\/[0-9a-f-]+$/);
  await friend.goto(`${league}/room`);
  const both = [page, friend];
  // Small: two grounds at once are a lot for a test machine.
  for (const p of both) await p.setViewportSize({ width: 320, height: 568 });
  for (const p of both)
    await p.getByRole('button', { name: 'Play in 3D' }).click({ timeout: 90_000 });
  for (const p of both)
    await p.getByRole('button', { name: 'Open the match' }).click({ timeout: 60_000 });
  const toss = (p: Page) => p.getByTestId('timed-toss').getByRole('button', { name: 'Bat' });
  const first = (p: Page) => box(p).getByRole('button', { name: /^Start/ });
  // One of them is asked, or the match has begun at once.
  const any = async (f: (p: Page) => ReturnType<typeof toss>) =>
    (await f(page).isVisible()) || (await f(friend).isVisible());
  await expect
    .poll(async () => (await any(toss)) || (await any(first)), { timeout: 60_000 })
    .toBe(true);
  for (const p of both) if (await toss(p).isVisible()) await toss(p).click();
  for (const p of both)
    await box(p)
      .getByRole('button', { name: /^Start/ })
      .click({ timeout: 90_000 });
  // Whoever has the pad bowls; the other one waits for him, and swings.
  await expect
    .poll(async () => (await pad(page).isVisible()) || (await pad(friend).isVisible()), {
      timeout: 60_000,
    })
    .toBe(true);
  const [bowler, batter] = (await pad(page).isVisible()) ? [page, friend] : [friend, page];
  await expect(batter.getByTestId('timed-waiting')).toContainText('chooses the ball');
  // All of it in reach, on the smallest phone too.
  await expect(pad(bowler)).toBeInViewport({ ratio: 1 });
  await batter.screenshot({ path: info.outputPath('waiting.png') });
  await swing(batter);
  for (let n = 1; n <= 3; n++) {
    await bowl(bowler);
    if (n === 1)
      await expect(bowler.getByTestId('timed-waiting')).toContainText(/is batting|review/);
    for (const p of [batter, bowler]) await expect(line(p)).not.toBeEmpty({ timeout: 90_000 });
    await bowler.screenshot({ path: info.outputPath(`bowler-${n}.png`) });
    await batter.screenshot({ path: info.outputPath(`batter-${n}.png`) });
    for (const p of [batter, bowler]) await seen(p);
    const runs = (p: Page) => box(p).getByTestId('score-strip').textContent();
    const score = (t: string | null) => /(\d+-\d+)/.exec(t ?? '')?.[1];
    expect(score(await runs(batter))).toBe(score(await runs(bowler)));
  }
  // Or its 3D goes on beside the next test.
  await friend.context().close();
});
