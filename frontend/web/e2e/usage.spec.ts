// P2-07 in a browser: usage analytics are opt-in. A person ticks the box at sign-up, then turns
// analytics off (their events are deleted) and on again in Settings; an admin sees weekly counts
// and how many accounts opted in, never a person. Throwaway example.test accounts.
import { expect, test } from '@playwright/test';
import { codes, signInOrUp, signUp } from '../test/e2e-steps';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? '';

test('opt in at sign-up, switch off and on in Settings, counts on the admin page', async ({
  browser,
  baseURL,
}, info) => {
  test.skip(!codes || !ADMIN_EMAIL, 'needs DEV_EMAIL_LOG and E2E_ADMIN_EMAIL');
  test.skip(info.project.name !== 'chrome', 'once is enough');
  const run = Date.now().toString(36);
  const page = async () => (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  const [neha, owner] = [await page(), await page()];

  await signUp(neha, `neha.${run}@example.test`, 'Neha', true);
  await neha.getByRole('link', { name: 'Settings' }).click();
  await expect(neha.getByTestId('analytics-state')).toContainText('On');
  await neha.getByRole('button', { name: 'Turn off and delete my usage events' }).click();
  await expect(neha.getByTestId('analytics-state')).toContainText('Off');
  await expect(neha.getByText('the ones we had for you are deleted')).toBeVisible();
  await neha.getByRole('button', { name: 'Turn on' }).click();
  await expect(neha.getByTestId('analytics-state')).toContainText('On');

  await signInOrUp(owner, ADMIN_EMAIL, 'Site Owner');
  await owner.getByRole('link', { name: 'Admin' }).click();
  await owner.getByRole('tab', { name: 'Usage' }).click();
  await expect(owner.getByTestId('usage-consent')).toContainText('accounts share usage events');
  // Neha's sign-up event was deleted with her withdrawal; the page still loads its weekly table
  // or says there is nothing yet, and never names anyone.
  const panel = owner.getByRole('tabpanel');
  await expect(panel).not.toContainText('Neha');
  await expect(panel).not.toContainText(`neha.${run}`);
});
