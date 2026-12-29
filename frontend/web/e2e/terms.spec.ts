// P3-05 in a browser: when the terms or privacy policy change, a signed-up person is sent to accept
// them again before playing. The change is stood in for by answering /api/me with NEEDS_TERMS
// until they accept (the server side is tested in backend/server/test/terms.test.ts). Throwaway
// example.test account.
import { expect, test } from '@playwright/test';
import { codes, signUp } from '../test/e2e-steps';

test('after a change of terms, accept the new versions to keep playing', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'once is enough');
  const run = Date.now().toString(36);
  await signUp(page, `terms.${run}@example.test`, 'Meera');
  let accepted = false;
  await page.route('**/api/me', async (route) => {
    // A request the page has already left behind (it moved on) needs no answer.
    const res = await route.fetch().catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res || !body) return route.abort().catch(() => {});
    await route.fulfill({
      response: res,
      json: accepted ? body : { ...body, state: 'NEEDS_TERMS' },
    });
  });
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().endsWith('/api/me/terms')) accepted = true;
  });
  await page.goto('/home');
  await expect(page).toHaveURL(/\/updated-terms\?next=%2Fhome/);
  await expect(page.getByRole('heading', { name: 'The terms have changed' })).toBeVisible();
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await expect(page.getByRole('alert')).toContainText('accept the updated terms');
  await page
    .getByLabel(
      /I accept the terms of use \(version 0\.1\) and have read the privacy policy \(version 0\.1\)/,
    )
    .check();
  await page.getByRole('button', { name: 'Accept and continue' }).click();
  await expect(page.getByRole('heading', { name: 'My leagues' })).toBeVisible();
  expect(accepted).toBe(true);
});
