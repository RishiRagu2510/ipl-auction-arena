# ADR 0040: Accepting changed terms and privacy policy

- Status: accepted
- Date: 19 December 2026
- Task: P3-05 (in part: the text waits for the lawyer)

## Owner decision (19 December 2026)

Build everything that does not depend on the wording now. The lawyer's text drops in later.

## How a new text goes in

1. Replace `TERMS_OF_USE_DRAFT.md` or `PRIVACY_POLICY_DRAFT.md`, with a new number on its "Version:" line. The word "draft" near the top makes the app show a draft notice; leave it out for the final text.
   - An optional section `## What changed ...` is shown to people when they accept again.
2. Change `TERMS_VERSION` or `PRIVACY_VERSION` in `backend/modules/identity/src/profile.ts` to the same number. The server refuses to start while a file's version and its constant differ, and a test checks them.

## What happens after a change

- Everyone whose accepted terms or privacy version is not the current one is in the account state `NEEDS_TERMS`.
- The server refuses them everything that needs a player (403 `TERMS_NOT_ACCEPTED`), including joining a live room, until they accept.
- The app sends them to "The terms have changed" (`/updated-terms`). The page shows each document's "What changed" section and asks them to tick "I accept the terms of use (version X) and have read the privacy policy (version Y)".
- Accepting calls `PUT /api/me/terms` with both versions it showed. An older version than the current one is refused, so someone who read an outdated page reads again.

## Records

- `identity.user_profiles` now also holds `privacy_version` and `privacy_seen_at` beside the terms version and date. Sign-up records both versions.
- Existing profiles count as privacy version 0.1 seen when they accepted the terms, because the sign-up box already said they had read the privacy policy.

## Still to do (P3-05 stays open)

- The texts themselves: the drafts still say "draft" and still have placeholders, waiting for the lawyer's review.
- Removing the draft notice and the placeholders is part of putting the final text in.
