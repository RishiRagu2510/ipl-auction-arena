// A match of the season in 3D (docs/adr/0110): against the computer, closed and opened again in the middle, played to
// its end and in the results; and between two owners, each his own half of every ball. Throwaway example.test
// accounts. Needs short steps (DEV_LINEUP_MS and DEV_READY_MS of about 20 to 40 seconds).
import { expect, type Locator, type Page, test } from '@playwright/test';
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
/** A wicket fell: the last of those to come walks in. */
async function sendIn(p: Page) {
  const cards = p.getByTestId('pick-player').filter({ hasText: 'Who comes in?' });
  if (!(await cards.isVisible())) return;
  // Gone already, if the handler below was first.
  await cards
    .getByRole('listitem')
    .getByRole('button')
    .last()
    .click({ timeout: 20_000 })
    .catch(() => {});
}
/** Whenever a wicket falls, as long as the test lasts. */
const sendsIn = (p: Page) =>
  p.addLocatorHandler(p.getByTestId('pick-player').filter({ hasText: 'Who comes in?' }), () =>
    sendIn(p),
  );
/** Heads; whoever has won the toss bowls first; and on to the match. */
async function toss(p: Page, shot?: string) {
  const panel = p.getByTestId('timed-toss');
  const [call, bowls, on] = ['Heads', 'Bowl', 'To the match'].map((name) =>
    panel.getByRole('button', { name, exact: true }),
  ) as [Locator, Locator, Locator];
  for (let i = 0; i < 200 && (await panel.isVisible()); i++) {
    for (const b of [call, bowls, on])
      if (await b.isVisible()) {
        if (shot) await p.screenshot({ path: shot.replace('#', String(i)) });
        await b.click({ timeout: 15_000 }).catch((e) => console.log(String(e).slice(0, 900)));
      }
    await p.waitForTimeout(300);
  }
}
/** Bowls by the keys: the meter goes, and Space stops it. */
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
  await expect(pad(p)).toContainText('Stop');
  // After a third of its way up: not over the line.
  await p.waitForTimeout(350);
  await p.keyboard.press(' ');
}
/** The ball is over: the next one is on its way, or to be bowled. */
const seen = (p: Page) =>
  expect
    .poll(
      async () => {
        await sendIn(p);
        return (
          (await pad(p).isVisible()) ||
          (await line(p).textContent()) === '' ||
          (await p.getByText(/chooses the (ball|next batter)/).isVisible())
        );
      },
      {
        timeout: 60_000,
        intervals: [80],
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
  await sendsIn(page);
  const start = box(page).getByRole('button', { name: /^Start (batting|bowling)$/ });
  const panel = page.getByTestId('timed-toss');
  await expect(panel).toContainText('Heads or tails?', { timeout: 60_000 });
  await expect(box(page).locator('canvas')).toHaveAttribute('data-ground', 'READY', {
    timeout: 60_000,
  });
  await audit(page, 'toss');
  await toss(page, info.outputPath('toss-#.png'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('begin.png') });
  // An Impact Player before the first ball: the bench, for whom, and then nobody else.
  const bring = box(page).getByRole('button', { name: 'Impact Player' });
  const cards = page.getByTestId('pick-player');
  await bring.click({ timeout: 60_000 });
  await expect(cards).toContainText('who comes on?');
  await audit(page, 'impact player');
  await cards.getByRole('listitem').getByRole('button').first().click();
  await expect(cards).toContainText('For whom?');
  await page.screenshot({ path: info.outputPath('impact.png') });
  await cards.getByRole('listitem').getByRole('button').last().click();
  await expect(cards).toBeHidden();
  await expect(bring).toHaveCount(0);
  await start.click({ timeout: 60_000 });
  const state = () =>
    page.evaluate(async (u) => (await fetch(u)).json(), url) as Promise<{
      status: string;
      myTurn: string | null;
      played: { impact?: unknown[] }[];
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
  expect((await state()).played[0]?.impact).toHaveLength(1);
  // Paused, and on again: by the button and by the key. The Impact Player waits there.
  await sendIn(page);
  await box(page).getByRole('button', { name: 'Pause' }).click();
  const menu = page.getByTestId('pause-menu');
  await expect(menu).toBeVisible({ timeout: 90_000 });
  await expect(menu.getByRole('button', { name: 'Impact Player' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('paused.png') });
  await audit(page, 'paused');
  await menu.getByRole('button', { name: 'Resume' }).click();
  await expect(menu).toBeHidden();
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
    await sendIn(page);
    const result = page.getByTestId('timed-result');
    for (let i = 0; i < 20 && !(await result.isVisible()); i++) {
      await sendIn(page);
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
  for (const p of both) await sendsIn(p);
  await Promise.all(both.map((p) => toss(p)));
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
  // One pauses it, both see it, the other one lets it go on.
  await box(batter).getByRole('button', { name: 'Pause' }).click();
  for (const p of both) await expect(p.getByTestId('pause-menu')).toBeVisible({ timeout: 20_000 });
  await bowler.screenshot({ path: info.outputPath('paused-by-him.png') });
  await bowler.getByTestId('pause-menu').getByRole('button', { name: 'Resume' }).click();
  for (const p of both) await expect(p.getByTestId('pause-menu')).toBeHidden({ timeout: 20_000 });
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
