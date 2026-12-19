# ADR 0035: Opt-in usage analytics

- Status: accepted
- Date: 19 December 2026
- Task: P2-07

## Owner decisions (19 December 2026)

1. **Withdrawing consent deletes past events.** It also stops new ones.
2. **Where people choose.** An unticked box at sign-up, and a new Settings page (linked in the header) to turn analytics on or off at any time.
3. **The admin dashboard** (an admin "Usage" tab) shows counts only:
   - each event per week for the last 12 weeks (weeks start Monday, UTC);
   - how many accounts have opted in.
   It never shows a person.

## Choices the docs did not cover

1. **The pseudonym is random, not a hash** (the README's schema comment said "keyed hash of the user id").
   - Consenting draws a random UUID into `user_profiles.analytics_id`, and events carry only that.
   - With no hash key there is no secret to keep or rotate, and once the code is dropped nothing links the events back to anyone.
   - Opting in again draws a new code.
   - A check keeps `analytics_id` and `analytics_consent_at` set together.
2. **No consent, no row.** The consent check is part of the insert: it selects the pseudonym of accounts that opted in and are not deleted.
   - The insert takes a share lock on the profile row, and withdrawing drops the code before deleting. An event recorded at the same moment as a withdrawal is therefore deleted or never stored.
3. **The fixed event list.** `AnalyticsEvent` in `@arena/contracts` is enforced twice: by Zod (strict props, no free text) and by a database CHECK.
   - Recorded now:
     - `SIGNED_UP`;
     - `LEAGUE_CREATED` and `LEAGUE_JOINED`;
     - `AUCTION_STARTED` (the creator; season number and kind);
     - `AUCTION_FINISHED` (every human owner; season number);
     - `RETENTION_SUBMITTED` (season number, players kept);
     - `ERROR` (a failure on our side for a signed-in person: the code and the route pattern only, such as `/api/leagues/:id`).
   - Reserved for their phases: `SESSION_SCHEDULED`, `SESSION_STARTED`, `MATCH_PLAYED`, `MATCH_PAUSED`.
   - No event holds a user id, email, name, IP address, room code, league id, chat text or password. A test searches the stored rows for each of them.
4. **Recording never breaks the action.** A failed insert is logged and dropped.
5. **Keeping.**
   - A daily job (`analytics.purge`, 03:37) deletes events older than 12 months.
   - Deleting an account deletes its events.
6. **Unknown server failures** now answer with the code `INTERNAL_ERROR`. They wrongly said `NOT_FOUND` before.
7. **The privacy draft** says that withdrawing deletes past events and how to choose. A lawyer should still confirm the opt-in model (README).
