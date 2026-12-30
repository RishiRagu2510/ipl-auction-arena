# 0082: The finished auction stays on show for 10 minutes

30 December 2026. Status: accepted (owner request). Amends ADR 0066.

After an auction the room went to the trade window within seconds, before anyone could look at the
squads. The "auction is over" screen now stays for 10 minutes, counting down, with the filled squads.

- **Only the screen waits.** The server fills the squads and opens the trade window at once, as before,
  so nothing can get stuck and the 48 hours are not shortened.
- **Each person for himself.** Continue moves only the one who presses it. The end of the 10 minutes is
  kept in the browser tab, so a reload does not restart it.
- It ends at once if the creator starts the season, and somebody who comes in later goes straight to the
  trade window.
