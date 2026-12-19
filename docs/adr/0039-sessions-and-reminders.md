# ADR 0039: Scheduled sessions and reminders

- Status: accepted
- Date: 19 December 2026
- Task: P3-03

## Owner decisions (19 December 2026)

1. **Email (decision D5): generic SMTP.**
   - `nodemailer` 10.6.7 sends through one `SMTP_URL` (`smtps://user:password@host:465`) with `EMAIL_FROM`, so any provider works and can be switched without code changes.
   - Without `SMTP_URL`, development prints emails to the terminal (and `DEV_EMAIL_LOG`), and production refuses to start.
   - Sign-in codes use the same sender.
2. **Web push** uses VAPID keys generated with `web-push` 4.0.0 and kept only in the owner's git-ignored `.env`, with the owner's email as the VAPID contact. Without the keys, push is off and the app hides it.

## What was built

- **Sessions.** The creator schedules a session on the league page: a date and time (in their own time zone; stored as an instant) and a note of up to 200 characters. The rules:
  - at least a minute ahead and at most a year;
  - at most 20 upcoming sessions per league;
  - the creator can cancel a session;
  - members see upcoming sessions in their own time zone, with "in N hours".
  - APIs: `GET`/`POST /api/leagues/:id/sessions` and `DELETE /api/leagues/:id/sessions/:sessionId`.
- **Reminders.**
  - Email 24 hours and 15 minutes before; web push 15 minutes before.
  - A worker job (`session.reminders`) runs every minute.
  - A reminder goes only to people who own a franchise in the league, have that kind switched on, and are not deleted or banned. Push goes only to browsers they registered.
- **Each reminder at most once.** Before sending, the job claims the reminder for each person in `league.session_reminders` (primary key: session, kind, person; `ON CONFLICT DO NOTHING`).
  - A second run, or a second worker at the same moment, finds nothing left to send.
  - A send that fails after its claim is not retried. This is the trade for never sending twice.
- **Skipped reminders.**
  - A reminder whose time had already passed when the session was scheduled is skipped (a session set 2 hours ahead gets only the 15-minute reminders).
  - Nothing is sent once a session has started or after it is cancelled.
- **Content.**
  - Email: the league name, how soon, the time in UTC (each person sees their own time zone in the app), the creator's note, a link to the room, and how to switch reminders off.
  - Push: the title and the note, and opening it goes to the room.
  - Never the room password or room code; a test checks.
- **Switches.**
  - `PUT /api/me/notification-preferences` turns email or push reminders on or off; both are on by default, as in the README schema. Settings shows both switches.
  - Settings also offers "Allow notifications on this browser" (`POST`/`DELETE /api/me/push-subscriptions`, https endpoints only).
  - A subscription the push service reports gone (404 or 410) is forgotten.
  - The service worker gets its push handlers from `public/push-sw.js` (Workbox `importScripts`).
- **Analytics.** Scheduling records `SESSION_SCHEDULED` for an account that opted in.

## Not yet

- `SESSION_STARTED` (there is no "start a session" action yet).
- The "My leagues" badge for a session starting.
- SMS (not in v1).
