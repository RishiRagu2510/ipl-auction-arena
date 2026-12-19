// Session reminders (README "Scheduled sessions and reminders"; ROADMAP P3-03 "done when": each
// reminder is sent once and nothing goes to people who opted out; docs/adr/0039). A worker job runs
// every minute: for each due reminder it finds the members who want it, claims it for them (so a
// second run or a second worker sends nothing more), then sends. A reminder holds the league name,
// how soon it starts, the time, the creator's note and a link: never the room password or code.
import {
  deletePushSubscription,
  type EmailSender,
  emailRecipients,
  pushRecipients,
} from '@arena/identity';
import { claimReminders, type DueReminder, dueReminders } from '@arena/league';
import type { Db } from '../db/client';
import type { PushSender } from '../notify/push';

export interface ReminderDeps {
  db: Db;
  email: EmailSender;
  push: PushSender | null;
  /** Where the web app runs (links in reminders). */
  appUrl: string;
  log?: { warn: (o: object, m: string) => void };
}

const when = (r: DueReminder) => (r.kind === 'EMAIL_24H' ? 'in 24 hours' : 'in 15 minutes');
const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export function reminderEmail(r: DueReminder, appUrl: string) {
  return {
    subject: `${r.leagueName} plays ${when(r)}`,
    text: [
      `Your Auction Arena league "${r.leagueName}" has a session ${when(r)}, at ${utc(r.startsAt)}.`,
      ...(r.note ? ['', `Note from the creator: ${r.note}`] : []),
      '',
      `Join the room: ${appUrl}/league/${r.leagueId}/room`,
      '',
      'You get these reminders because you are a member of this league. Switch them off in Settings.',
      'Auction Arena is an unofficial fan game.',
    ].join('\n'),
  };
}

/** Sends every reminder due now; returns how many emails and push messages went out. */
export async function sendDueReminders(
  d: ReminderDeps,
  now = Date.now(),
): Promise<{ emails: number; pushes: number }> {
  let emails = 0;
  let pushes = 0;
  for (const r of await dueReminders(d.db, now)) {
    if (r.kind === 'PUSH_15M') {
      if (!d.push) continue;
      const targets = await pushRecipients(d.db, r.memberIds);
      const claimed = new Set(
        await claimReminders(
          d.db,
          r.sessionId,
          r.kind,
          targets.map((t) => t.userId),
        ),
      );
      for (const t of targets.filter((x) => claimed.has(x.userId)))
        for (const s of t.subscriptions) {
          try {
            const result = await d.push.send(s, {
              title: `${r.leagueName} plays in 15 minutes`,
              body: r.note ?? 'Tap to join the room.',
              url: `/league/${r.leagueId}/room`,
            });
            if (result === 'gone') await deletePushSubscription(d.db, s.endpoint);
            else pushes++;
          } catch (err) {
            d.log?.warn({ err }, 'push reminder not sent');
          }
        }
      continue;
    }
    if (!d.email.sendMail) continue;
    const targets = await emailRecipients(d.db, r.memberIds);
    const claimed = new Set(
      await claimReminders(
        d.db,
        r.sessionId,
        r.kind,
        targets.map((t) => t.userId),
      ),
    );
    const mail = reminderEmail(r, d.appUrl);
    for (const t of targets.filter((x) => claimed.has(x.userId))) {
      try {
        await d.email.sendMail({ to: t.email, ...mail });
        emails++;
      } catch (err) {
        d.log?.warn({ err }, 'email reminder not sent');
      }
    }
  }
  return { emails, pushes };
}
