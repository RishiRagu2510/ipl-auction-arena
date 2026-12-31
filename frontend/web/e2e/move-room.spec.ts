// Live in one league's room, opening another's: one press moves there (docs/adr/0097). Throwaway
// example.test account.
import { expect, test } from '@playwright/test';
import { codes, signUp } from '../test/e2e-steps';

test('from one room to another', async ({ page }, info) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  await signUp(page, `move.${Date.now().toString(36)}@example.test`, 'Asha');
  const rooms: string[] = [];
  for (const name of ['First', 'Second']) {
    if (rooms.length) await page.goto('/');
    await page.getByLabel('League name').fill(name);
    await page.getByLabel('Room password', { exact: true }).first().fill('moving password');
    await page.getByRole('button', { name: 'Create league' }).click();
    await expect(page).toHaveURL(/\/league\/[0-9a-f-]+$/);
    rooms.push(`${page.url()}/room`);
  }
  await page.goto(rooms[0] as string);
  await expect(page.getByText('Live', { exact: true })).toBeVisible();
  const other = await page.context().newPage();
  await other.goto(rooms[1] as string);
  await expect(other.getByText('You are already live in "First"')).toBeVisible();
  await other.screenshot({ path: info.outputPath('refused.png') });
  await other.getByRole('button', { name: 'Enter here instead' }).click();
  await expect(other.getByText('Live', { exact: true })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Start the auction' })).toBeVisible();

  // The first tab says so, and can take over again.
  const back = page.getByRole('button', { name: 'Continue here' });
  await back.click();
  await expect(page.getByText('You are already live in "Second"')).toBeHidden();
  await expect(page.getByText('Live', { exact: true })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Continue here' })).toBeVisible();
});
