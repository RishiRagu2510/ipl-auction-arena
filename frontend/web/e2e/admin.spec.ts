// P1-14 in a browser: the admin hides a reported message, bans an account, imports the real
// players.csv after a preview, hides and restores a player, and reads the audit log. A member
// sees no Admin link and is turned away from /admin. The server runs with ADMIN_EMAILS set to
// E2E_ADMIN_EMAIL. Throwaway example.test accounts.
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  codeFor,
  codes,
  codesSent,
  createLeague,
  joinLeague,
  signInOrUp,
  signUp,
} from '../test/e2e-steps';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? '';
const PLAYERS_CSV = fileURLToPath(new URL('../../../data/input/players.csv', import.meta.url));

test('the admin page: reports, a ban, an import and a player', async ({
  browser,
  baseURL,
}, info) => {
  test.skip(!codes || !ADMIN_EMAIL, 'needs DEV_EMAIL_LOG and E2E_ADMIN_EMAIL');
  test.skip(info.project.name !== 'chrome', 'once is enough');
  test.setTimeout(120_000);
  const run = Date.now().toString(36);
  const page = async () => (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  const [owner, asha, ravi] = [await page(), await page(), await page()];

  // Two members chat; Asha reports Ravi's message.
  await signUp(asha, `asha.${run}@example.test`, 'Asha');
  const code = await createLeague(asha, `Admin League ${run}`, 'admin password', 'Mumbai Indians');
  const leagueUrl = asha.url();
  const raviEmail = `ravi.${run}@example.test`;
  await signUp(ravi, raviEmail, 'Ravi');
  await expect(ravi.getByRole('link', { name: 'Admin' })).toHaveCount(0);
  await ravi.goto('/admin');
  await expect(ravi.getByText('This page is for admins only.')).toBeVisible();
  await ravi.goto('/home');
  await joinLeague(ravi, code, 'admin password', 'Chennai Super Kings');
  await expect(ravi.getByRole('heading', { name: `Admin League ${run}` })).toBeVisible();
  await asha.goto(`${leagueUrl}/room`);
  await ravi.goto(`${leagueUrl}/room`);
  await expect(ravi.getByTestId('room-status')).toHaveText('Live');
  await ravi.getByTestId('chat-input').fill(`Report me ${run}`);
  await ravi.getByTestId('chat-input').press('Enter');
  const msg = asha.getByTestId('chat-message').filter({ hasText: `Report me ${run}` });
  await msg.getByRole('button', { name: "Options for Ravi's message" }).click();
  await msg.getByRole('button', { name: 'Report' }).click();
  await msg.getByRole('radio', { name: 'Spam' }).check();
  await msg.getByRole('button', { name: 'Send report' }).click();
  await expect(asha.getByTestId('chat-note')).toContainText('hidden for you');

  // The admin hides it for everyone.
  await signInOrUp(owner, ADMIN_EMAIL, 'Site Owner');
  await owner.getByRole('link', { name: 'Admin' }).click();
  await expect(owner.getByRole('heading', { name: 'Admin' })).toBeVisible();
  await owner.getByRole('tab', { name: 'Reports' }).click();
  const report = owner
    .getByTestId('report-queue')
    .getByRole('listitem')
    .filter({ hasText: `Report me ${run}` })
    .first();
  await expect(report).toContainText('Spam, reported by Asha');
  await report.getByRole('button', { name: 'Hide for everyone' }).click();
  await expect(
    ravi.getByTestId('chat-message').filter({ hasText: `Report me ${run}` }),
  ).toHaveCount(0);

  // The admin bans Ravi: his room closes; signing in is refused with the reason.
  await owner.getByRole('tab', { name: 'Accounts' }).click();
  await owner.getByLabel('Email, name or account id').fill(raviEmail);
  await owner.getByRole('button', { name: 'Search' }).click();
  await owner.getByRole('button', { name: 'Ban…' }).click();
  await owner.getByLabel(/Why/).fill('Spam in league chat');
  await owner.getByRole('button', { name: 'Ban Ravi' }).click();
  await expect(owner.getByTestId('account-results')).toContainText('Banned');
  await expect(ravi.getByTestId('room-status')).not.toHaveText('Live');
  await ravi.goto('/sign-in');
  await ravi.getByLabel('Email').fill(raviEmail);
  const sent = codesSent(raviEmail);
  await ravi.getByRole('button', { name: 'Email me a code' }).click();
  await ravi.getByLabel('6-digit code').fill(await codeFor(raviEmail, sent));
  await ravi.getByRole('button', { name: 'Sign in' }).click();
  await expect(ravi.getByRole('alert')).toContainText('This account has been banned.');
  await asha.goto(leagueUrl);
  await expect(
    asha.getByRole('listitem').filter({ hasText: 'Chennai Super Kings' }),
  ).not.toContainText('Ravi');

  // Import: the real players.csv, previewed, then applied.
  await owner.getByRole('tab', { name: 'Import' }).click();
  await owner.getByTestId('import-file').setInputFiles(PLAYERS_CSV);
  await expect(owner.getByTestId('import-summary')).toContainText('0 errors');
  await expect(owner.getByTestId('import-summary')).toContainText('447 rows in the file');
  await owner.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(owner.getByTestId('import-done')).toContainText('players.csv applied.');

  // A player: hidden (shown as "Player <id>"), then restored.
  await owner.getByRole('tab', { name: 'Players' }).click();
  await owner.getByLabel('Player name or id').fill('Karun Nair');
  await owner.getByRole('button', { name: 'Search' }).click();
  const karun = owner.getByTestId('player-results').getByRole('listitem').first();
  await karun.getByRole('button', { name: /^Hide/ }).click();
  await expect(karun).toContainText('Shown as "Player 3" · hidden from future pools');
  await karun.getByRole('button', { name: 'Restore' }).click();
  await expect(karun).toContainText('Shown as "Karun Nair"');

  // Everything is in the audit log.
  await owner.getByRole('tab', { name: 'Audit log' }).click();
  const log = owner.getByTestId('audit-log');
  for (const action of [
    'report.hide',
    'user.ban',
    'import.preview',
    'import.apply',
    'player.hide',
    'player.restore',
  ])
    await expect(log).toContainText(action);
});
