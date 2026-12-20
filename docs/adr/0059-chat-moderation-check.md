# ADR 0059: The chat moderation check

- Status: done; the staged rollout (the rest of P7-06) waits for a server and the owner's group
- Date: 20 December 2026
- Task: P7-06 (first part)

## The check: every moderation promise in the README, and its evidence

| README promise | Evidence | Result |
| --- | --- | --- |
| Messages up to 300 characters | `chat.test.ts` "length: 300 characters pass, 301 and empty are refused" | pass |
| One message per second per person | `chat.test.ts` "rate: one message per second per person" | pass |
| A profanity filter that masks; real player and team names never masked | `chat.test.ts` filter tests: English and Hindi words masked, every catalog name untouched, masked text is what is stored and sent | pass, with gaps (below) |
| A Report button; reports go to the admin's review queue | `chat.test.ts` (the reporter stops seeing it; one report per person; members only; not your own); `admin.test.ts` (the queue lists message, league, sender, reasons); `chat.spec.ts` and `admin.spec.ts` in a browser | pass |
| An admin can hide a message (for everyone) | `chat.test.ts` "a hidden message disappears for everyone, live and in the history"; `admin.test.ts` | pass |
| An admin can ban an account | `admin.test.ts` (sessions end, sign-in refused, franchise to a bot, unban lets back; not self or another admin; a reason required); `admin.spec.ts` (the banned player's room closes) | pass |
| The creator can mute or remove a member in their own league | `chat.test.ts` (mute lengths, "until unmuted", expiry; only the creator; a removed member cannot post); `chat.spec.ts` | pass |
| Every admin action is audited | `admin.test.ts` "lists the latest actions, newest first" | pass |
| Messages are deleted after 30 days | `chat.test.ts` "messages older than 30 days are deleted"; the daily `chat.purge` job | pass |
| Leagues never share data | chat history is members only (`chat.test.ts` "history: members only"); reports show only the reported message | pass |

All 21 chat tests, the admin tests, and the chat and admin browser tests pass.

## Gaps the check found, and the owner's decisions (20 December 2026)

A probe of the filter (allprofanity 2.4.0, the newest release) against common evasions and everyday cricket talk found:

- **Caught well:** spaced letters ("f u c k"), symbols ("f*ck", "chu+iya"), digits ("sh1t"), stretched letters, zero-width characters, full-width letters, and Devanagari.
- **Missed:** "fuk", "fvck", "wanker", "bsdk", "bsdka", "lodu", "kamine".
  - **Decision: add them** to a reviewed list, `EXTRA_BLOCKED_WORDS` in `backend/modules/league/src/chat-names.ts`. Each entry has a reason, and a test covers each one.
- **Masked mild banter:** "sucks" ("that bid sucks"), "saala", "pagal", "ullu", "gadha", "bewakoof", "butt", "chamcha".
  - **Decision: allow mild banter.** These are in `MILD_ALLOWED_WORDS`, never masked, with a test.
  - Slurs, sexual words and the stronger Hindi abuse stay masked.
- **A masked Devanagari word left a vowel sign behind** (a word became "****ू"). The vowel sign is now masked too, with a test.
- **Display names and league names were not filtered at all.** Other players see both.
  - **Decision: refuse them.** Sign-up and league creation answer `NAME_NOT_ALLOWED` ("That name has a word we do not allow. Please choose another name.") when the filter would mask any word.
  - Real player and team names are always allowed, because the filter allows every word of them. Tests cover both pages' requests, and that nothing is saved.

Names can only be set at sign-up and league creation; there is no rename. A name that predates this change stays until an admin acts on it.

## Consequences

- **Changing the lists.** The two word lists change only with the owner, each entry with when and why, like the reviewed names list (ADR 0026).
- **What no filter catches.** Abuse spelled in ways no filter knows is left to Report, the creator's mute and remove, and the admin's hide and ban, which all pass.
- **The rest of P7-06,** the staged rollout to a small group, needs a hosted server, the monitoring switched on (ADR 0058), and the owner's choice of the first group. A plan to agree with the owner when the server exists:
  - one league of the owner's friends for one full season;
  - the owner watches the report queue and the dashboard;
  - then more leagues if there are no blocking problems.
