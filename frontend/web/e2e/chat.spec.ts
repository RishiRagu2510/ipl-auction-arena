// P1-13 in a browser: two members chat in the room; the creator mutes and unmutes; a report hides
// the message for the reporter only. Throwaway example.test accounts.
import { expect, test } from '@playwright/test';
import { codes, createLeague, joinLeague, signUp } from '../test/e2e-steps';

test('chat, mute and report between two members', async ({ browser, baseURL }) => {
  test.skip(!codes, 'needs DEV_EMAIL_LOG');
  const run = Date.now().toString(36);
  const a = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  const b = await (await browser.newContext(baseURL ? { baseURL } : {})).newPage();
  await signUp(a, `host.${run}@example.test`, 'Asha');
  const code = await createLeague(a, `Chat League ${run}`, 'chat password', 'Mumbai Indians');
  const leagueUrl = a.url();
  await signUp(b, `guest.${run}@example.test`, 'Ravi');
  await joinLeague(b, code, 'chat password', 'Chennai Super Kings');
  await expect(b.getByRole('heading', { name: `Chat League ${run}` })).toBeVisible();
  await a.goto(`${leagueUrl}/room`);
  await b.goto(`${leagueUrl}/room`);
  for (const p of [a, b]) await expect(p.getByTestId('room-status')).toHaveText('Live');

  // Ravi types (B in the chat box must not bid) and presses Enter; both see it.
  await b.getByTestId('chat-input').fill('Best of luck, bidding starts soon');
  await b.getByTestId('chat-input').press('Enter');
  for (const p of [a, b])
    await expect(p.getByTestId('chat-log')).toContainText('Best of luck, bidding starts soon');
  await expect(b.getByTestId('chat-log')).toContainText('Ravi (you)');

  // Asha mutes Ravi for 10 minutes: his box is disabled and he is told until when.
  await a.getByRole('button', { name: "Options for Ravi's message" }).click();
  await a.getByRole('button', { name: 'Mute for 10 minutes' }).click();
  await expect(b.getByTestId('chat-muted')).toContainText('The creator muted you until');
  await expect(b.getByTestId('chat-input')).toBeDisabled();
  await expect(a.getByTestId('mute-list')).toContainText('Ravi');

  // Asha unmutes him; he can write again.
  await a.getByRole('button', { name: 'Unmute Ravi' }).click();
  await expect(b.getByTestId('chat-input')).toBeEnabled();
  await b.getByTestId('chat-input').fill('Thanks for unmuting');
  await b.getByRole('button', { name: 'Send message' }).click();
  // Within a second of his first message: refused, and his words come back to send again.
  const refused = await b
    .getByTestId('chat-note')
    .filter({ hasText: 'One message a second' })
    .waitFor({ timeout: 1500 })
    .then(() => true)
    .catch(() => false);
  if (refused) {
    await expect(b.getByTestId('chat-input')).toHaveValue('Thanks for unmuting');
    await b.waitForTimeout(1000);
    await b.getByRole('button', { name: 'Send message' }).click();
  }
  await expect(a.getByTestId('chat-log')).toContainText('Thanks for unmuting');

  // Asha reports the second message: it disappears for her only.
  const second = a.getByTestId('chat-message').filter({ hasText: 'Thanks for unmuting' });
  await second.getByRole('button', { name: "Options for Ravi's message" }).click();
  await second.getByRole('button', { name: 'Report' }).click();
  await second.getByRole('radio', { name: 'Spam' }).check();
  await second.getByRole('button', { name: 'Send report' }).click();
  await expect(a.getByTestId('chat-note')).toContainText('hidden for you');
  await expect(a.getByTestId('chat-log')).not.toContainText('Thanks for unmuting');
  await expect(b.getByTestId('chat-log')).toContainText('Thanks for unmuting');

  // After a reload the history keeps it that way.
  await a.reload();
  await expect(a.getByTestId('chat-log')).toContainText('Best of luck');
  await expect(a.getByTestId('chat-log')).not.toContainText('Thanks for unmuting');
});
