# ADR 0027: Admin page

- Status: accepted
- Date: 18 December 2026
- Task: P1-14

## Owner decisions (18 December 2026)

1. **Admins come from `ADMIN_EMAILS`** in the git-ignored `.env` (a comma list; letter case and spaces do not matter). The server makes `identity.admin_users` match it at start-up and on each check. Nobody can make another admin from the web.
2. **"Signed in recently" means the current sign-in is under 12 hours old.** An older session gets 403 `SIGN_IN_AGAIN`, with "please sign out and sign in again".
3. **Reports are hidden or dismissed.** "Hide for everyone" hides the message (`chat.deleted` goes to the room) and closes all its open reports as ACTIONED. "Dismiss" leaves the message, closes its reports as DISMISSED, and it stays hidden for whoever reported it.
4. **No account-wide admin mute in v1.** Admins hide messages and ban; creators mute within their league. README updated.
5. **Imports are uploaded in the browser** (players.csv or teams.csv), previewed, then applied.
6. **Players no longer in players.csv leave future pools** (`is_active = false`). They stay for history and existing squads, and a later file that lists them again brings them back.

## Choices the docs did not cover

7. **The admin check runs before the body is read** (a Fastify `onRequest` hook on `/api/admin`). Every admin route therefore answers a non-admin with 403 `FORBIDDEN` (401 when signed out) whatever is sent. A test walks every `/api/admin` path in the OpenAPI document. A banned admin is refused too.
8. **Audit rows are written in the same transaction as the change** (ban, unban, hide or dismiss a report, hide, rename or restore a player, import preview, import apply). There is no change without its record. Searches and reading the queue or the log are not recorded.
9. **Bans:**
   - No session can be created for a banned account: a Better Auth session hook refuses with 403 `BANNED`, and the sign-in page says "This account has been banned."
   - Existing sessions are deleted at once.
   - Open room connections are closed through a Valkey channel (`<prefix>:kick-user`) that every WebSocket server listens on.
   - The account's franchises go to bots in every league, the same way as leaving, with creator duty passing on. Unbanning does not give franchises back.
   - An admin cannot ban themselves or another admin. A reason of 3 to 300 characters is required and kept in the audit log.
10. **Players:**
    - Hide: out of future pools, shown as "Player <id>" everywhere.
    - Rename: shown under a corrected name, keeping the pool place.
    - Restore: the real name and the pool place come back.
    - The real name stays in the catalog and in the audit row.
11. **Import:**
    - One parser (`catalog/src/csv.ts`) for the seed and the import. It requires the exact header, refuses quotes, and names every bad line.
    - The preview stores the file in `catalog.pending_imports` with a fingerprint of the planned changes. Apply works once, within a day, and only if the catalog has not moved since (otherwise 409 `IMPORT_CHANGED`: upload again).
    - teams.csv must hold the ten franchises 1 to 10.
    - The reserve list (`reserve_players.csv`) is not imported here yet; it comes with P1-09 once the owner's file exists.
    - Imports only change future pools: a running auction keeps the pool it started with.
12. **`/api/me` says `isAdmin`**, so the app shows an Admin link. The page is a tab set (arrow keys move between tabs): Reports, Accounts, Players, Import, Audit log (the latest 100).
13. **Found on the way (corrected 18 December 2026):** the P1-07 worker-kill test failed now and then, for two reasons.
    - The test checked the ledger the moment the last row appeared, but the worker clears an entry just after saving it. The test now waits for the clear.
    - A real fault: the worker acknowledged and deleted each ledger entry in two separate commands, so a worker killed between them left an acknowledged entry that no worker would ever claim. No bid was lost, because the row was already saved, but the entry stayed in the ledger for good. Both commands now go in one Valkey transaction (MULTI/EXEC; see ADR 0020), and a regression test checks it.
