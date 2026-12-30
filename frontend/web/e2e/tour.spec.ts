// The tour for somebody new (docs/adr/0083): opens once after signing up, step by step, and again from How
// to play. Throwaway example.test account.
import { expect, test } from '@playwright/test';
import { codeFor, codes } from '../test/e2e-steps';

test('a new person gets the tour once', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  const email = `tour.${Date.now().toString(36)}@example.test`;
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Your name in leagues').fill('Tour');
  await page.getByLabel(/I accept the/).check();
  await page.getByLabel('I am 18 or older.').check();
  const tour = page.getByTestId('tour');
  await expect(tour).toHaveCount(0);
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(tour).toContainText('Step 1 of 6');
  // A reload in the middle does not lose it.
  await page.reload();
  for (let i = 1; i <= 6; i++) {
    await expect(tour).toContainText(`Step ${i} of 6`);
    await tour.screenshot({ path: info.outputPath(`step-${i}.png`) });
    if (i < 6) await page.keyboard.press(i % 2 ? 'ArrowRight' : 'Enter');
  }
  await tour.getByRole('button', { name: 'Back' }).click();
  await expect(tour).toContainText('Step 5 of 6');
  await page.keyboard.press('ArrowRight');
  await tour.getByRole('button', { name: 'Let’s play' }).click();
  await expect(tour).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'My leagues' })).toBeVisible();
  await expect(tour).toHaveCount(0);

  await page.goto('/how-to-play');
  await page.setViewportSize({ width: 375, height: 667 });
  await page.getByRole('button', { name: 'Show me the tour' }).click();
  await expect(tour).toContainText('Step 1 of 6');
  await page.screenshot({ path: info.outputPath('phone.png') });
  await page.keyboard.press('Escape');
  await expect(tour).toHaveCount(0);
});
