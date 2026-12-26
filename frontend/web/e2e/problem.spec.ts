// "Something went wrong" (docs/adr/0073): a member reports a problem from the room without leaving
// it; when a screen breaks he sees a way out, not a blank page, and the report says what broke; the
// admin reads both. The server runs with ADMIN_EMAILS set to E2E_ADMIN_EMAIL. Throwaway
// example.test accounts.
import { expect, test } from '@playwright/test';
import { codes, createLeague, signInOrUp, signUp } from '../test/e2e-steps';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? '';

test('report a problem from the room and from a broken screen', async ({ page, browser }, info) => {
  test.skip(!codes || !ADMIN_EMAIL, 'needs DEV_EMAIL_LOG and E2E_ADMIN_EMAIL');
  test.skip(info.project.name !== 'chrome', 'one browser is enough');
  const run = Date.now().toString(36);
  await page.setViewportSize({ width: 375, height: 740 });
  await signUp(page, `problem.${run}@example.test`, 'Asha');
  await createLeague(page, `Problem ${run}`, 'problem password', 'Mumbai Indians');
  await page.goto(`${page.url()}/room`);
  await expect(page.getByTestId('room-status')).toHaveText('Live');
  const dialog = page.getByTestId('problem-dialog');
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Please write a few words');
  await dialog.getByRole('textbox').fill(`The squads list is empty ${run}`);
  await page.screenshot({ path: info.outputPath('dialog.png') });
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog).toContainText('Your report was sent');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('room-status')).toHaveText('Live'); // never left the room

  // A screen that breaks: chat times cannot be written, so the room cannot be drawn.
  await page.evaluate(() => {
    Date.prototype.toLocaleTimeString = () => {
      throw new Error('broken on purpose');
    };
  });
  await page.getByTestId('chat-input').fill('hello');
  await page.getByTestId('chat-input').press('Enter');
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('broken.png') });
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await dialog.getByRole('textbox').fill(`The room broke ${run}`);
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog).toContainText('Your report was sent');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Load the page again' }).click();
  await expect(page.getByTestId('room-status')).toHaveText('Live');

  const admin = await (await browser.newContext()).newPage();
  await signInOrUp(admin, ADMIN_EMAIL, 'Site Owner');
  await admin.goto('/admin');
  const list = admin.getByTestId('problem-list');
  const broke = list.getByRole('listitem').filter({ hasText: `The room broke ${run}` });
  await expect(broke).toContainText('broken on purpose');
  await expect(broke).toContainText(`Problem ${run}`);
  await expect(list).toContainText(`The squads list is empty ${run}`);
  await admin.screenshot({ path: info.outputPath('admin.png'), fullPage: true });
  await broke.getByRole('button', { name: 'Done' }).click();
  await expect(broke).toHaveCount(0);
});
