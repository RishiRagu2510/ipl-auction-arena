# ADR 0026: League chat

- Status: accepted
- Date: 18 December 2026
- Task: P1-13

## Owner decisions (18 December 2026)

1. **Filter: `allprofanity` 2.4.0** (MIT, no dependencies, no install scripts; checked before use). It covers English plus Hindi in Devanagari and Roman script (Hinglish), Bengali, Tamil and Telugu, and catches leet-speak.
2. **A filtered word is masked** with asterisks of the same length; the message is still sent. The masked text is what is stored and what everyone receives.
3. **Mutes: the creator picks the length** at mute time: 10 minutes, 1 hour, 24 hours, or until unmuted (stored as `'infinity'`). The creator can unmute at any time; a timed mute ends on its own.
4. **Reports name a reason** (abuse or harassment, hate, sexual content, spam, something else) with an optional note of up to 300 characters. The reported message is hidden for the reporter only, until an admin decides (P1-14).
5. **Real names are never masked.** `allprofanity` masked "Dalal" (Yash Dalal, in the player list) and "Harshit" (Harshit Rana, not in the list yet). Every word of every catalog player, reserve, team and country name is allowed automatically, and `backend/modules/league/src/chat-names.ts` holds a short reviewed list for real names not yet in the catalog (starting with `harshit`). A test runs the filter over all 295 real player names.

## Choices the docs did not cover

6. **Order of checks for `chat.send`:** still a member (a removed member is refused at once), not muted, text 1 to 300 characters after trimming, at most one message a second per person (a Valkey key with a 1-second expiry, per account, across leagues), then masked, saved and published.
7. **Chat rides the room stream.** `chat.message` events get a room sequence number like auction events, so a client that drops and RESUMEs gets missed messages too. On a fresh `room.state` the client reads the history again. Refusals go straight back to the sender, so they can arrive before or after the room's copy of an earlier message; tests accept either order.
8. **Messages remember the sender's franchise** (new column `franchise_id`), so the badge stays right after franchises change hands. Names come from the identity module at read time, so a deleted account shows as "Former owner".
9. **One report per person per message.** Reporting again changes nothing and is not an error. A person cannot report their own message.
10. **Mute notices.** `chat.muted` and `chat.unmuted` go to the room. The app shows them only to the member concerned (their box is disabled, with the end time) and to the creator (the "Muted members" list). Nobody else sees them.
11. **Keeping 30 days.** A daily job (`chat.purge`, 03:23 UTC) deletes older messages, and the history never shows anything older even before the job runs. Reports go with their message.
12. **Hiding** (`hideChatMessage`) hides a message for everyone and sends `chat.deleted`. The admin page that calls it comes with P1-14.
13. **The filter's allow-list is rebuilt from the catalog every hour**, so new players need no restart.
14. **Screen:** the chat sits under the lot in the room. It is a `role="log"` list with up to 200 messages on screen and "Show earlier messages" for older ones. Enter sends. A 300-character counter is shown, and the B key never bids while typing. A refused message's words come back into the box.
