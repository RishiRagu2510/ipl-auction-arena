// The timing match on trial (docs/adr/0086): a whole match against the computer, on a phone and a wide
// screen, bowling with the speed meter and batting with the keys and buttons. Throwaway example.test account.
import { expect, type Page, test } from '@playwright/test';
import { audit, findings, report } from '../test/a11y';
import { codes, openTab, signUp } from '../test/e2e-steps';

async function openQuick(page: Page, who: string) {
  await signUp(page, `${who}.${Date.now().toString(36)}@example.test`, 'Asha');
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
}

test('two overs a side, batting and bowling with timing', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(1_500_000);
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
  await openQuick(page, 'timed');
  // Two games to choose from.
  await expect(page.getByRole('button', { name: 'Play hand cricket' })).toBeVisible();
  await look('choice');
  await page.getByRole('button', { name: 'Play the match' }).click();
  const box = page.getByTestId('timed');
  await expect(box.getByText('Batting order').first()).toBeVisible();
  await box.getByRole('button', { name: 'Night' }).click();
  await box.getByRole('button', { name: 'Dry' }).click();
  await expect(box.getByTestId('surface-words')).toContainText('spinners');
  await look('menu');
  await box.getByRole('button', { name: 'Bowl first' }).click();
  await box.getByRole('button', { name: 'Start bowling' }).click({ timeout: 60_000 });
  // First who bowls, from cards.
  const cards = page.getByTestId('pick-player');
  await expect(cards).toContainText('Who bowls over 1?');
  await look('cards');
  await audit(page, 'who bowls');
  await cards.getByRole('button', { pressed: false }).first().click();
  await expect(cards).toBeHidden();
  await look('bowling');
  // The picture and the button to press fit on a phone's screen together.
  await expect(box.getByTestId('bowl-pad')).toBeInViewport({ ratio: 1 });
  await expect(box.locator('canvas')).toHaveAttribute('data-ground', 'READY');
  await audit(page, 'timed bowling');

  // Beside the pitch the picture turns under the hand, and the page stays as it was.
  const picture = box.locator('canvas');
  const before360 = await picture.screenshot();
  await page.mouse.move(28, 330);
  await page.mouse.down();
  await page.mouse.move(90, 310, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('turned-phone.png') });
  expect((await picture.screenshot()).equals(before360)).toBe(false);
  await expect(box.getByTestId('bowl-pad')).toBeEnabled();

  // The whole ground from above, everybody named; the match waits meanwhile.
  await box.getByRole('button', { name: 'Whole ground' }).click();
  await expect(page.getByText('All 11 in the field.')).toBeVisible();
  await expect(box.getByTestId('bowl-pad')).toBeHidden();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('ground-phone.png') });
  await audit(page, 'whole ground');
  await page.keyboard.press('g');
  await expect(box.getByTestId('bowl-pad')).toBeEnabled();

  // The cursor: dragged on the pitch with the hand, moved with the keys, and the ball's name says what it is.
  const spot = page.getByTestId('timed-spot');
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.waitForTimeout(2500);
  await expect(spot).toContainText('Good length, on the stumps');
  await page.mouse.click(600, 200);
  await page.mouse.move(600, 210);
  await page.mouse.down();
  await page.mouse.move(600, 560, { steps: 6 });
  await page.mouse.up();
  await expect(spot).toContainText(/Short|Bouncer/);
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('cursor-short.png') });
  for (let i = 0; i < 50; i++) await page.keyboard.press('ArrowUp');
  await expect(spot).toContainText(/Yorker|Full/);
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown');
  await page.setViewportSize({ width: 375, height: 740 });
  await page.waitForTimeout(1500);

  // Over or around the wicket, by hand and by key.
  const side = box.getByRole('group', { name: 'Side of the wicket' });
  const around = side.getByRole('button', { name: 'Around the wicket' });
  await around.click();
  await expect(around).toHaveAttribute('aria-pressed', 'true');
  await box.getByRole('button', { name: 'Outswing' }).click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: info.outputPath('around-phone.png') });
  await expect(box.getByTestId('bowl-pad')).toBeInViewport({ ratio: 1 });
  await audit(page, 'around the wicket');
  await page.keyboard.press('o');
  await expect(around).toHaveAttribute('aria-pressed', 'false');
  await box.getByRole('button', { name: 'Fast', exact: true }).click();

  // Paused and on again, by the button and by the key.
  const menu = page.getByTestId('pause-menu');
  await box.getByRole('button', { name: 'Pause' }).click();
  await expect(menu).toContainText('Paused');
  await page.screenshot({ path: info.outputPath('paused.png') });
  await audit(page, 'paused');
  await page.keyboard.press('p');
  await expect(menu).toBeHidden();

  // His own field: a ready-made one, a man moved by hand and one by the keys, and it stays.
  const editor = page.getByTestId('field-editor');
  await box.getByRole('button', { name: 'Set field' }).click();
  await editor.getByRole('button', { name: 'Attacking' }).click();
  await expect(editor.getByRole('button', { name: /^Slip, / })).toHaveCount(2);
  const map = (await editor
    .getByRole('group', { name: /The ground from above/ })
    .boundingBox()) as {
    x: number;
    y: number;
    width: number;
  };
  const from = (await editor.getByRole('button', { name: /^Midwicket, / }).boundingBox()) as {
    x: number;
    y: number;
  };
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(map.x + map.width / 2, map.y + map.width * 0.03, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId('field-words')).toContainText(/Long-o[nf]f?, /);
  await editor.getByRole('button', { name: /^Mid-on, / }).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await page.screenshot({ path: info.outputPath('field-phone.png') });
  await audit(page, 'field editor');
  await editor.getByRole('button', { name: 'Use this field' }).click();
  await expect(editor).toBeHidden();

  const start = box.getByRole('button', { name: 'Start batting' });
  const go = box.getByTestId('bowl-pad');
  // An LBW appeal that goes against him: he asks for the third umpire.
  const ask = page.getByTestId('review-ask');
  await page.addLocatorHandler(ask, async () => {
    await page.screenshot({ path: info.outputPath('review-ask.png') });
    await ask.getByRole('button', { name: 'Review (R)' }).click();
    await expect(page.getByTestId('third-umpire')).toBeVisible();
    await page.waitForTimeout(4000);
    await page.screenshot({ path: info.outputPath('review.png') });
  });
  let balls = 0;
  let seen = false;
  for (; balls < 30; balls++) {
    await expect(start.or(go.and(page.locator(':enabled')))).toBeVisible({ timeout: 60_000 });
    if (await start.isVisible()) break;
    // His own bowlers, and only the balls each of them has.
    const who = cards.getByRole('listitem').getByRole('button');
    if (await cards.isVisible()) {
      const open = who.and(page.locator(':enabled'));
      await open.nth(balls % (await open.count())).click();
    }
    const kinds = box.getByRole('group', { name: 'Ball', exact: true }).getByRole('button');
    await kinds.nth(balls % (await kinds.count())).click();
    if (balls === 1) await page.screenshot({ path: info.outputPath('second-bowler.png') });
    // Up over the pad: the marker runs. Up again, pressed or only flicked, or a key: he bowls.
    const flick = (press: boolean) =>
      go.evaluate((el, down) => {
        const r = el.getBoundingClientRect();
        const send = (type: string, up: number) =>
          el.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 1,
              pointerType: 'mouse',
              buttons: down ? 1 : 0,
              bubbles: true,
              clientX: r.x + r.width / 2,
              clientY: r.y + r.height - 8 - up,
            }),
          );
        if (down) send('pointerdown', 0);
        // At once: on a slow machine a swipe drawn out is one with the finger held first.
        for (const n of [0, 1, 2, 3, 4]) send('pointermove', n * 11);
        if (down) send('pointerup', 44);
      }, press);
    if (balls % 3 === 1) await page.keyboard.press('o');
    await flick(true);
    await expect(go).toContainText('Stop');
    if (!seen) {
      seen = true;
      await page.waitForTimeout(300);
      await look('meter');
    }
    await page.waitForTimeout(450);
    if (balls % 3 === 2) await page.keyboard.press('Space');
    else await flick(balls % 3 === 0);
    await expect(page.getByTestId('timed-line')).toContainText('km/h', { timeout: 60_000 });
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
  await expect(box.getByTestId('swipe-hint')).toBeVisible();
  await expect(box.getByTestId('score-tab')).toHaveText(/^You need \d+ from \d+ balls?$/);
  // A wicket: the next in the order.
  const sent = cards.getByRole('button', { name: /^Send / });
  await page.addLocatorHandler(sent, () => sent.click());
  for (let i = 0; i < 40 && !(await result.isVisible()); i++) {
    // The line is empty from the run-up to the bat: long, on a slow machine.
    await expect(page.getByTestId('timed-line').or(result).first()).toBeVisible({
      timeout: 60_000,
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
        { timeout: 180_000 },
      );
      await audit(page, 'timed batting');
    }
    // Another shot every ball, by the keys.
    await page.keyboard.press(['ArrowUp', 'd', 's', 'i', 'b'][i % 5] as string);
  }
  await expect(result).toHaveText(/You won!|The computer won\.|A tie!/, { timeout: 90_000 });
  await look('result');
  await expect(box.getByTestId('match-board')).toContainText('Match scorecard');
  await expect(box.getByTestId('scorecard-result')).toContainText(/won by|tie/);
  await audit(page, 'scorecard of a 3D match');
  await box.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('quick').getByLabel('Play against')).toBeVisible();
  expect(findings.slice(before), report()).toEqual([]);
});

test('batting with a swipe over the picture', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(500_000);
  const before = findings.length;
  await page.setViewportSize({ width: 375, height: 740 });
  await openQuick(page, 'swipe');
  await page.getByRole('button', { name: 'Play the match' }).click();
  const box = page.getByTestId('timed');
  await box.getByRole('button', { name: 'Bat first' }).click();
  const start = box.getByRole('button', { name: 'Start batting' });
  await expect(start).toBeVisible({ timeout: 60_000 });
  await audit(page, 'swipe start');
  // Who opens: the third and the first of the order, by their cards.
  await box.getByRole('button', { name: 'Change the openers' }).click();
  const cards = page.getByTestId('pick-player');
  const men = cards.getByRole('listitem').getByRole('button');
  await expect(men).toHaveCount(4);
  await page.screenshot({ path: info.outputPath('openers.png') });
  await audit(page, 'who opens');
  const third = ((await men.nth(2).textContent()) ?? '').trim();
  await men.nth(0).click();
  await men.nth(1).click();
  await men.nth(2).click();
  await men.nth(0).click();
  await cards.getByRole('button', { name: 'These two open' }).click();
  const opening = (
    (await box.getByTestId('openers').getByRole('listitem').first().textContent()) ?? ''
  )
    .replace(/⭐.*|Batter.*|Keeper.*|All-rounder.*/, '')
    .replace(/^[A-Z]{2,4}(?=[A-Z])/, '')
    .trim();
  expect(third).toContain(opening);
  await expect(box.getByTestId('score-strip')).toContainText(new RegExp(`${opening}\\*`, 'i'));
  await page.screenshot({ path: info.outputPath('start.png') });
  await start.click();
  await expect(box.getByTestId('swipe-hint')).toBeVisible();
  await expect(box.getByTestId('score-strip')).toBeInViewport({ ratio: 1 });
  await expect(box.getByTestId('field-map')).toBeVisible();
  // The switch, by hand and by key.
  const low = box.getByRole('button', { name: 'Along the ground' });
  await expect(async () => {
    // It is there while a ball is on its way: on a slow machine that may end in between.
    await page.keyboard.press('ArrowDown');
    await expect(low).toHaveAttribute('aria-pressed', 'true', { timeout: 700 });
    await page.keyboard.press('ArrowUp');
    await expect(low).toHaveAttribute('aria-pressed', 'false', { timeout: 700 });
  }).toPass({ timeout: 60_000 });
  // What is said the moment he hits, as it is gone again soon.
  await page.evaluate(() => {
    const told: string[] = [];
    Object.assign(window, { told });
    new MutationObserver(() => {
      const el = document.querySelector('[data-testid="swung"]');
      if (el?.textContent && told.at(-1) !== el.textContent) told.push(el.textContent);
    }).observe(document.body, { childList: true, subtree: true });
  });
  const line = page.getByTestId('timed-line');
  const ways = [
    [70, -70],
    [-80, 0],
    [0, 80],
    [70, 60],
  ] as const;
  // As fast as a finger, whatever the machine: a swipe every 150 ms. One of them comes while the ball is in the
  // air, and only that one counts.
  await page.evaluate(() => {
    const at = { way: [70, -70] as readonly [number, number] };
    Object.assign(window, { at });
    const el = document.querySelector('[data-testid="timed"] canvas');
    let turn = 0;
    const send = (type: string, k: number, buttons = 1) =>
      el?.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: 'mouse',
          buttons,
          bubbles: true,
          clientX: 190 + at.way[0] * k,
          clientY: 420 + at.way[1] * k,
        }),
      );
    setInterval(() => {
      if (document.querySelector('[data-testid="timed-line"]')?.textContent) return;
      // Pressed and not, in turn: a mouse only has to be flicked.
      const press = turn++ % 2 === 0;
      if (press) send('pointerdown', 0);
      for (const n of [0, 1, 2, 3, 4])
        setTimeout(() => send('pointermove', n / 4, press ? 1 : 0), n * 14);
      if (press) setTimeout(() => send('pointerup', 1), 70);
    }, 150);
  });
  // Who comes in: asked only when a wicket has fallen.
  const asks = cards.filter({ hasText: 'Who comes in?' });
  let asked = 0;
  const sendIn = async () => {
    if (!(await asks.isVisible())) return;
    if (!asked++) {
      await page.screenshot({ path: info.outputPath('who-comes-in.png') });
      await audit(page, 'who comes in');
    }
    await men.last().click();
  };
  let hits = 0;
  for (const [n, way] of ways.entries()) {
    await page.evaluate((w) => {
      (window as unknown as { at: { way: readonly number[] } }).at.way = w;
    }, way);
    await expect(line).not.toBeEmpty({ timeout: 70_000 });
    if (!/No shot/.test((await line.textContent()) ?? '')) hits++;
    await page.screenshot({ path: info.outputPath(`swipe-${n}.png`) });
    // Three out: his innings is over.
    const over = box.getByRole('button', { name: 'Start bowling' });
    await expect(async () => {
      await sendIn();
      expect((await line.textContent()) === '' || (await over.isVisible())).toBe(true);
    }).toPass({ timeout: 70_000 });
    if (await over.isVisible()) break;
  }
  expect(hits).toBeGreaterThanOrEqual(2);
  // On until somebody is out, or the innings is over.
  const ended = box.getByRole('button', { name: 'Start bowling' });
  for (let n = 0; n < 12 && !asked && !(await ended.isVisible()); n++) {
    await expect(line).not.toBeEmpty({ timeout: 70_000 });
    await expect(async () => {
      await sendIn();
      expect((await line.textContent()) === '' || (await ended.isVisible()) || asked > 0).toBe(
        true,
      );
    }).toPass({ timeout: 70_000 });
  }
  const told = await page.evaluate(() => (window as unknown as { told: string[] }).told);
  expect(told.length).toBeGreaterThanOrEqual(2);
  // The swipe up to the right.
  expect(told.join('\n')).toMatch(/(Big hit|Inside out)$/m);
  expect(findings.slice(before), report()).toEqual([]);
});

test('an LBW decision against him: the review, asked for in time', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(1_000_000);
  const before = findings.length;
  await page.setViewportSize({ width: 375, height: 740 });
  await openQuick(page, 'review');
  await page.getByRole('button', { name: 'Play the match' }).click();
  const box = page.getByTestId('timed');
  const ask = page.getByTestId('review-ask');
  // He leaves every ball: sooner or later one hits his pads and he is given out.
  await page.evaluate(() => {
    setInterval(() => {
      if ((window as unknown as { seen?: boolean }).seen) return;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l' }));
      for (const b of document.querySelectorAll<HTMLButtonElement>('[data-testid="timed"] button'))
        if (/^(Skip|Start batting|Bat first|Send )/.test(b.textContent ?? '')) b.click();
        // The innings is over without one: again from the start.
        else if (b.textContent === 'Exit' && document.body.textContent?.includes('Start bowling'))
          b.click();
      for (const b of document.querySelectorAll<HTMLButtonElement>('button'))
        if (b.textContent === 'Play the match') b.click();
    }, 300);
  });
  await expect(ask).toBeVisible({ timeout: 800_000 });
  await page.evaluate(() => Object.assign(window, { seen: true }));
  await expect(ask).toContainText('LBW');
  await page.screenshot({ path: info.outputPath('ask.png') });
  await page.keyboard.press('r');
  const third = page.getByTestId('third-umpire');
  await expect(third).toContainText('Your review');
  await expect(third).toContainText(/Pitching(In line|Outside)/, { timeout: 30_000 });
  await expect(third).toContainText(/Wickets(Hitting|Umpire's call|Missing)/, { timeout: 30_000 });
  await page.screenshot({ path: info.outputPath('third.png') });
  await expect(box.getByTestId('timed-line')).toContainText(/LBW!|Not out/, { timeout: 30_000 });
  expect(findings.slice(before), report()).toEqual([]);
});
