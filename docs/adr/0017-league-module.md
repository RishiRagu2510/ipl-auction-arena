# ADR 0017: League module (create, join, limits)

- Status: accepted
- Date: 17 December 2026
- Task: P1-04

## Owner decisions (17 December 2026)

1. **Real Valkey from the start.** The owner chose to install Docker rather than use a stand-in. The tests run against real Valkey 9.2.2: CI uses a service container, the owner uses Docker Compose (`valkey/valkey:9.2.2`), and Claude's shell uses Valkey built from its 9.2.2 source. `VALKEY_URL` defaults to `redis://127.0.0.1:6379`. Without a reachable Valkey, the tests stop with a message saying how to start it.
2. **Per-network limit: 50 failed joins in 15 minutes, then a 15-minute lock.** Many people in India share one IP address (mobile networks, hostels, offices), so this limit is ten times the per-account one. An IPv6 address counts by its first 64 bits, because one home or phone usually holds a whole /64. An IPv4 address inside IPv6 (`::ffff:a.b.c.d`) counts as IPv4.
3. **The creator picks a franchise** when creating a league (`CreateLeagueRequest.franchiseId`). The other nine start as bots.
4. **Joining with several franchises free and none chosen** is refused with `FRANCHISE_CHOICE_NEEDED` and the list of free franchises (`ApiError.freeFranchises`). The list is sent only after the password was right. With one free franchise, the joiner simply gets it. A taken one gives `FRANCHISE_TAKEN`. Both codes are new in `@arena/contracts`.

## Choices the docs did not cover

5. **Counters.** One Lua script records a failure against both limits atomically: `INCR` with an expiry set on the first failure (a fixed window), and on reaching the limit a lock key with its own expiry. A correct password clears that account's counter for the code; the network counter stays. The keys hold user ids, room codes and networks, never a password.
6. **Same reply, same time.** A wrong password and an unknown code both give `INVALID_ROOM_CODE_OR_PASSWORD` and both count as failures. An unknown code is checked against a dummy hash, so it takes as long as a wrong password.
7. **Room codes** are 8 characters from the 32 letters and digits without look-alikes (no I, O, 0 or 1). Each comes from a random byte's low 5 bits, so there is no bias. A clash with an existing code is retried.
8. **Room passwords** are hashed with the sign-in library's scrypt (`hashSecret` in `@arena/identity`), as the README asks.
9. **Season 1 is created with the league:** `MEGA`, `SETUP`, purse `purse_base`. "My leagues" always has a season to show. The season's frozen rules are written when it leaves `SETUP`.
10. **"Needs you" badge:** the latest season is in `RETENTION`, or a scheduled session has started or starts within 15 minutes.
11. **Leaving, removal and the creator role.** The franchise goes to a bot. A creator who leaves passes the role to the most recently active other human (as in ADR 0016). A creator cannot remove themselves; they leave instead. A removed member may rejoin with the code and password, since the README describes no bans by creators beyond chat mutes.
12. **10 leagues per account** is checked on create and on join, inside the transaction.

## Not done here

- HTTP routes (P1-05), the one-live-room lock and seat tokens (P1-06), and the hand-over of a bot franchise at a safe point inside an auction or match (P1-08).
