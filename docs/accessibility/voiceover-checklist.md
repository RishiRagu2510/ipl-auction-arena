# VoiceOver check for the owner (P7-03)

About 15 minutes on your Mac, in Safari (VoiceOver works best with Safari). The automatic audit
checks names, roles, contrast and keyboard focus; only a person can tell whether the game
**makes sense when heard**. This is that check.

## Before you start

1. Start the game as usual (`pnpm dev`) and open `http://localhost:5173` in **Safari**.
2. Turn VoiceOver on: **Cmd + F5** (or press Touch ID three times). Turn it off the same way.
3. The keys you need (VO = **Control + Option**, held together):
   - **Tab** / **Shift + Tab**: next or previous button, link or field.
   - **VO + Right / Left arrow**: read the next or previous thing on the page.
   - **VO + U**: the rotor, a list of headings, links and form fields. Arrow keys to move, Enter to go.
   - **VO + Space**: press the thing VoiceOver is on.
   - **Control**: stop speaking.
4. Have a second browser window (any browser, VoiceOver off) signed in as a friend, so there is
   someone to bid against.

For each step, tick **OK** or write what was wrong in the **Notes** column: what you heard, and what
you expected to hear.

## The checklist

| # | Do this | You should hear | OK? | Notes |
|---|---|---|---|---|
| 1 | Open the sign-in page. Press Tab once. | "Skip to content, link". | | |
| 2 | Sign in with your email and the code. Enter a wrong code first. | The error read out without moving to it ("…code is wrong…"). | | |
| 3 | On My leagues, open the rotor (VO + U) and look at Headings. | "My leagues", "Create a league", "Join a league", each one making sense on its own. | | |
| 4 | Create a league: fill the name and password, pick a franchise with the arrow keys. | Each field's label; each franchise's full name and whether it is selected. | | |
| 5 | In the league lobby, find the room code. | The code read out, and how friends use it. | | |
| 6 | Enter the room. | "Live" (the room status). | | |
| 7 | Start the auction. Do not move; just listen for 30 seconds. | Each new player announced with his base price; each new bid with the amount and the franchise; "going once", "going twice", and who bought him for how much. Not so much talk that it never stops. | | |
| 8 | Press **B** to bid (with VoiceOver on, you may need VO + Space on the Bid button instead). | Your bid confirmed, or a plain-word refusal (for example, purse too low). | | |
| 9 | Tab to the purses and squads. Open one franchise's squad. | The franchise, purse left, and its players. | | |
| 10 | Type a chat message and press Enter. | Your message read back or confirmed; a friend's new messages announced once, not every message ever. | | |
| 11 | After the auction, start the matches. In the lineup screen, set a player's place. | Each player's name with "place", and the choices XI, SUB, Out. Captain and keeper choices read with the player's name. | | |
| 12 | Choose "Play over by over", make a call, confirm the over. | The call options with their names; what happened in the over, when it ends. | | |
| 13 | Find the table and the cap races. | The table read as a table: row by row, with column names (Played, Won, Points…). | | |
| 14 | Open Season history, a match, its scorecard and "Ball by ball". | Batting and bowling read as tables; ball by ball readable over by over. | | |
| 15 | Settings: switch the reminders off and on. | "Email me 24 hours and 15 minutes before, switch/checkbox, on/off". | | |
| 16 | Anywhere: zoom the page to 200% (Cmd + plus, four times). | Nothing cut off; no sideways scrolling except wide tables. | | |

## Send back

Paste the table (or just the rows that were not OK) into the chat. Anything marked not OK becomes a
fix and a test, and the audit closes when everything is OK.
