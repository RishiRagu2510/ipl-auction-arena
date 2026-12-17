# ADR 0019: WebSocket gateway (rooms, seats, RESUME, one live room)

- Status: accepted
- Date: 17 December 2026
- Task: P1-06

## Owner decision (17 December 2026)

1. **Members may enter their league's room at any time.** The creator starts the auction, retention or matches from inside. There is no separate "open the room" step.

## Choices the docs did not cover

2. **Seat tokens.** `POST /leagues/:id/seat` gives a signed-in member a token: 32 random bytes, kept only in Valkey for 15 minutes. A newer token for the same user and room replaces the older one ("one per room per user"). The WebSocket presents it in a new `room.enter` command. The token never goes in the URL, which proxies log. Entering also checks that the token's owner is the signed-in user and is still a member.
3. **Contract changes.**
   - `room.enter { seatToken, lastSeq? }` replaces the planned `resume` command: entering with `lastSeq` is the RESUME.
   - `room.leave {}` leaves the room.
   - The `seat.moved` event tells an old tab its seat went to a newer one; the old connection then closes with code 4409.
   - Error events may carry `liveLeague` with `ALREADY_LIVE_ELSEWHERE`.
   - `SeatResponse` is the HTTP reply.
   - `pong` and `error` repeat the last room seq, and only room events advance it.
4. **Room events.** Each room has a Valkey stream whose entry ids are `0-<seq>`, with seq 1, 2, 3 and so on per room. One Lua script both counts and appends, so seqs never collide across processes. Every payload is checked against the contract before it is written. The last 5,000 events are kept (approximately; a mega auction makes a few thousand).
   - A client resuming within that range gets exactly the events after its `lastSeq`.
   - A client that missed more, or whose seq is ahead of the room (Valkey lost its data), gets a fresh `room.state` at the current head.
5. **No gaps, no repeats.** A connection listens first and holds back new events. It then sends what the client missed, then the held events, skipping any seq it already sent. One blocking reader per ws process (`XREAD`, 200 ms) serves all its rooms. Tested with two drops mid-stream (each `terminate`, no close handshake), reconnecting to the other ws server: 300 of 300 events, in order, each exactly once.
6. **One live room at a time.** A Valkey key per account holds `league|connection`, and one Lua script decides the outcome:
   - The seat is free, or this connection already holds it: taken.
   - Another connection holds the same league: the seat moves (the newest tab takes it). The old holder is told through Valkey pub/sub, on whatever process it is.
   - Another league is held: refused, with the message `You are live in "<league>". Leave that room first.`

   The holding process refreshes the key every third of its lifetime: `LIVE_SEAT_TTL_SECONDS`, 30 by default. A crashed process's seats therefore free themselves within 30 s; a clean close or `room.leave` frees them at once.
7. **room.state** comes from the league roster and the catalog's overseas flags (each module reads only its own tables). Purse is the season purse less the prices of players under contract, until the auction's purse ledger (P1-10) owns it. `lot` is null until the auction engine (P1-07).
8. **Activity.** Entering a room sets the member's `last_active_at`, which decides who takes over creator duty.
9. **Commands** on one connection run one at a time, in arrival order. Room commands (bid, RTM, retention, chat) answer `FORBIDDEN` until their tasks add them, and `NOT_IN_ROOM` outside a room.

## README correction

The tech-stack row said seat tokens let "one account sit in several rooms at once". That contradicts the decided rule of one live room at a time (README "Leagues per account", "Decided and confirmed"), so the row now says what seat tokens do.

## Not done here

- The auction engine's events and the live lot (P1-07); bots covering an absent owner at a safe point (P1-08); a reconnect grace period before a bot covers a dropped owner (with bots); chat (phase 2).
