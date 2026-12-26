# 0072: Quick matches, alerts, head-to-head, a guide, phones and a clean-up

26 December 2026. Asked for by the owner ("Build 1 to 4 and" the three below). The numbers and details
are Claude's choices, for the owner to change. No database change.

**Quick match.** Hand cricket over 5 overs a side with the squads as they are and the computer's best
XI, from the room once the auction is over. One over a bowler, as 4 of 20 in a full match. Against
the computer it starts at once, without a clock; a friend is asked first (5 minutes to answer), and
then the clock and the takeover of ADR 0068 and 0070 apply. **It counts for nothing:** not the table,
statistics, ratings or head-to-head. The owner was asked whether it should count and had not
answered; not counting changes no season rule. It lives in Valkey for an hour and is never written to
the database, so losing Valkey loses only friendlies. One a franchise at a time; either player may
leave, which ends it for both. The moves are shared with season matches (`services/hand-moves.ts`).

**"Your turn" alerts.** Web push, built on the session reminders (ADR 0039), with the same switch in
Settings and the same VAPID keys: when the auction starts or the retention window opens (not to the
person who did it), when my match's lineups open, and when a friend asks for a quick match. Each once.
Someone away from the room hears about matches at most every 30 minutes, so an evening's matchdays do
not ring all night. An alert holds the league's name, team names and a link. Silent when the room is
already in front of the person. The league page offers to turn them on.

**Head-to-head.** In League history: my wins and losses against each friend now in the league, over
its seasons. Only season matches for which both of us pressed Ready; so bots, matches the AI covered
and "Simulate the rest" are left out. It follows the team: if a team changed hands between two
people, both people's matches count for it, as the database does not keep who owned a team when.

**How to play.** One public page (`/how-to-play`), linked from the footer and My leagues. Its numbers
repeat the README's: change both together.

**Phones.** `phone.spec.ts` plays a season at 375 px and fails if any screen is wider than the phone or
has a button under 24 px. Fixed from it: the header takes one line; the room's name and the creator's
buttons are smaller, so the Bid button is in view without scrolling; the retention price is no longer
cut off; the shortlist star and lineup buttons are bigger. During the auction the reaction bar no longer
sticks to the top of a phone, where it could cover what has focus.

**Clean-up.**
- Gemini is asked about a bot's trade before the database transaction, not inside it: its answer (up
  to 4 seconds) held the season's lock. All rules are checked again inside.
- Invite links pointed to `/leagues`, which was never a page. They now open Join a league with the code
  filled in, also after signing in; old links work too.
- Three server tests and an engine test failed at random because of the tests, not the game: the
  engine's changed an over the side never reached, being all out; one waited 60 s between lots
  when the first lot had opened before Skip to tournament (3 s in the game); one bid for a franchise that
  might already have 8 overseas players; the other expected the Impact substitute to bat in the place of the
  player he replaced, but he bats last.
- The older browser tests follow today's screens again.

**Putting it online.** The server first, then the web app. Alerts need `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` on the server.
