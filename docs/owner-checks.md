# Owner checks: what only you can do

Two things close the remaining tasks: the gate checks (G2 to G5) and the VoiceOver check (P7-03).
The phone frame rate and the reserve file are no longer needed (owner, 20 Dec 2026). Do them in any order. For each one,
paste the result into the chat. Anything that is not OK becomes a fix and a test.

## Before you start: run the game on your Mac

```bash
cd ~/Desktop/IPL
docker compose -f infra/compose/dev.yml up -d     # PostgreSQL and Valkey
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev                                          # opens http://localhost:5173
```

Sign-in codes appear in the terminal running `pnpm dev`, unless SMTP is set up. To see the Admin
page, put your email in `ADMIN_EMAILS` in `.env`.

**Faster auctions for the checks.** A full mega auction takes about an hour at the real speed. For
the gate checks, add these lines to `.env`, then restart `pnpm dev`. Remove them afterwards. They
are refused in production anyway.

```
DEV_AUCTION_TIMER_MS=1500
DEV_AUCTION_GAP_MS=300
DEV_BOT_THINK_MS=200
DEV_RTM_TIMER_MS=8000
```

Use two browsers, for example Chrome and Safari (or one private window), so you can be two owners.

---

## 1. Gate G2: season 2 from season 1 squads (about 20 minutes)

1. In Chrome, sign up and create a league. In Safari, sign up as a second owner and join it with the room code and password.
2. Both enter the room. The creator presses **Start the auction**. Bid on a few players from both browsers, and let the bots and the fill do the rest.
3. When the season reaches the league stage, the creator presses **Start the matches**, then **Simulate the rest…**, then **Start season 2**.
4. Check that:
   - [ ] Season 2 opens with **Season 2: retention**, and every purse shows **₹125 Cr** (₹120 Cr plus ₹5 Cr).
   - [ ] Each owner sees their own season 1 squad to choose from.
   - [ ] You cannot keep more than **6** players (at most 5 capped and 2 uncapped). Try more: it is refused.
   - [ ] After retention closes, each kept player's price has come off that owner's purse.
   - [ ] Each owner's **RTM cards = 6 minus players kept**.
   - [ ] In the mini auction, when a player you released is sold to the other owner, you are offered **Right to match**. Use it once, and check that the player joins your squad at the winning price.
   - [ ] When the mini auction ends, every squad has 18 to 25 players and at most 8 overseas.

**Paste back:** "G2 OK", or the boxes that failed and what you saw.

## 2. Gate G3: seasons, reminders, admin (about 20 minutes)

1. **Season kinds.** In your league's settings, set **Mega auction every 3 seasons** (the default) and save. The line under it should read:
   - [ ] season 2 mini, season 3 mini, season 4 mega, … (a mega every 3rd season from season 1)

   Change it to 2 and check that the line changes; change it back.
2. **Reminders.** In the league lobby, schedule a session **20 minutes from now** with a note.
   - [ ] The other owner sees it in their own time.
   - [ ] About 15 minutes before it starts, a reminder email arrives (or appears in the `pnpm dev` terminal if SMTP is not set). If you allowed notifications, a browser push also arrives.
   - [ ] In **Settings**, switch the email reminder off, schedule another session, and check that no email comes.
3. **Admin page** (your email in `ADMIN_EMAILS`):
   - [ ] As the second owner, report a chat message. It appears under **Reports**; **Hide for everyone** removes it from both browsers.
   - [ ] **Accounts:** find the second owner and ban them with a reason. Their room closes, and signing in again says they are banned. Unban them.
   - [ ] **Players:** hide one player, and check they are gone from a new league's auction pool. Restore them.
   - [ ] **Audit log** lists each of these actions.

**Paste back:** "G3 OK", or what failed.

## 3. Gates G4 and G5: matches and stats (about 10 minutes)

The automated tests already cover both. Look at them once yourself:

- [ ] **G4:** In the season 1 league from G2, open **Season history**. You should see the champion, the table, every match, and a scorecard with **Ball by ball**.
- [ ] **G5:** Open a scorecard and add up one batter's runs and one bowler's wickets for the season. Check they match that player's line in **Players** in Season history.
- [ ] **G5:** After the rollover to season 2, no owner can see a player rating anywhere (they are only used by bots and the AI).

**Paste back:** "G4 OK, G5 OK", or what did not match.

## 4. Phone frame rate (P6-01, gate G6): not needed

You decided on 20 Dec 2026 that the 3D matches go ahead and must suit any phone: the match center will lower its own detail on slower phones. You can still try `/spike` on a phone for fun.

## 5. VoiceOver (P7-03) (about 15 minutes)

Follow `docs/accessibility/voiceover-checklist.md`, in **Safari** on your Mac.

**Paste back:** the rows that were not OK, with what you heard, or "VoiceOver all OK".

## 6. Reserve players file (P1-09): not needed

You decided on 20 Dec 2026 that there is no reserve list. A squad still under 18 after the fill plays the season if it can field 11 players, and fills up at the next auction.
