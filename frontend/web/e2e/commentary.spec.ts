// The auction commentator in a real room (owner requests, 20 December 2026): off by default; when
// switched on, the strip shows full lines (player, set and base price; the first bid; the result)
// while the voice says one word per moment; the choice is remembered; switching off stops both.
// The browser's voice is replaced by a recorder, so the test hears exactly what would be said.
// Throwaway example.test account.
import { expect, type Page, test } from '@playwright/test';
import { codes, createLeague, signUp } from '../test/e2e-steps';

const WORDS = [
  'Next!',
  'Open!',
  'Once!',
  'Twice!',
  'Sold!',
  'Matched!',
  'Unsold!',
  'Accelerated!',
  'Finished!',
];

/** Replaces speechSynthesis with a recorder that "speaks" each line in 50 ms. */
async function recordVoice(page: Page) {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak(u: SpeechSynthesisUtterance) {
          spoken.push(u.text);
          setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 50);
        },
        cancel() {},
        getVoices: () => [],
      },
    });
  });
}
const spoken = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.slice());

test('the commentator: off by default, full lines on screen, one spoken word each', async ({
  page,
}, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  test.setTimeout(360_000);
  await recordVoice(page);
  const run = Date.now().toString(36);
  await signUp(page, `voice.${run}@example.test`, 'Voice');
  await createLeague(page, `Voice ${run}`, 'voice password', 'Mumbai Indians');
  const room = `${page.url()}/room`;
  await page.goto(room);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  // Off by default: no switch pressed, no strip.
  const sw = page.getByTestId('commentary-switch');
  // The switch is on the lot panel, which shows once the auction starts; check the default there.
  await page.getByRole('button', { name: 'Start the auction' }).click();
  await expect(page.getByTestId('lot-player')).toBeVisible({ timeout: 15_000 });
  await expect(sw).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('commentary')).toHaveCount(0);
  await page.waitForTimeout(1_500);
  expect(await spoken(page)).toEqual([]);

  // On: the next player is introduced with his set and base price.
  await sw.click();
  await expect(sw).toHaveAttribute('aria-label', 'Commentary on');
  const strip = page.getByTestId('commentary');
  // The lot on show may be in a long bidding war (bots): wait for the next player to come up.
  await expect(strip).toContainText(/(Next up|On the block now|Here comes): .+, base price ₹/, {
    timeout: 120_000,
  });
  // Bid at once: the strip names the opening bid (unless a bot was quicker) and a result follows.
  await expect
    .poll(
      async () => {
        if (
          await page
            .getByTestId('bid-button')
            .isEnabled()
            .catch(() => false)
        )
          await page.keyboard.press('b');
        return (await strip.textContent()) ?? '';
      },
      { timeout: 30_000, intervals: [300] },
    )
    .toMatch(/open the bidding at ₹/);
  await expect(strip).toContainText(/Sold!|Unsold/, { timeout: 120_000 });
  const said = await spoken(page);
  expect(said.length).toBeGreaterThan(0);
  for (const w of said) expect(WORDS).toContain(w);
  expect(said).toContain('Open!');

  // Remembered after a reload.
  await page.goto(room);
  await expect(page.getByTestId('commentary-switch')).toHaveAttribute('aria-pressed', 'true');

  // Off: the strip goes and nothing more is said.
  await page.getByTestId('commentary-switch').click();
  await expect(page.getByTestId('commentary')).toHaveCount(0);
  const quiet = (await spoken(page)).length;
  await page.waitForTimeout(8_000);
  expect((await spoken(page)).length).toBe(quiet);
});
