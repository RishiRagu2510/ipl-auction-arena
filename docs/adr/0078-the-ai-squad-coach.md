# 0078: The squad coach asks a real AI

29 December 2026. Owner: "it should be original ai suggestion". Until now the "AI Squad Coach" was a
formula in the browser. It now asks Google's Gemini. The details are Claude's choices, for the owner to
change. **It is advice only:** the auction's rules decide every bid, and bots do not use it.

**What it says.** For the player on the block: go for him, only at a good price, or leave him; the price
to stop at; and one sentence why. The badge follows the price (*Stop here* once it is passed).

**One question a lot,** when the first owner's page asks, for every owner in the league together: each is
told only about his own team. An auction of about 440 players is about 440 questions, however many
friends play. Free Gemini projects were reported in late 2026 at about 500 a day and 15 a minute for this
model; Google does not publish the numbers and may change them.

**When there is no answer** (no key, the limit, slower than 6 seconds) the old budget rule is shown, called
*Squad guide*, and says that it is not AI. After the day's limit nothing is asked for an hour.

**What is sent.** The player's role, base price and record in this league; each owner's purse, places left
and squad by role; what players of that role went for; how many are still to come. **No names,** not the
player's either: with it the AI could speak from real IPL records, which the game never shows (rule 7).
Google may use what a free project sends to improve its products, and forbids personal data there.

**The answer is checked.** The stop price is cut to what the owner may bid; below the base price it becomes
*leave him*; a reason with any figure in it is left out, as it may be invented.

**Gemini in general.** `gemini-2.5-flash`, used for bots' trades, was replaced by Google on 1 December 2026;
both uses now ask `gemini-3.5-flash-lite` (`GEMINI_MODEL` picks another). The key goes in a header, not in
the address. `pnpm ai:check` says whether the key works, without showing it.

**For the owner to know.** Google's terms: people must be 18 or older (the game is 18+ already); for players
in the EEA, Switzerland or the UK a paid project is needed. The privacy draft names Gemini; the lawyer
should check it.

**Putting it online.** No database change. Add `GEMINI_API_KEY` on Render. One new address,
`GET /leagues/:id/auction/advice`; with an older server the page shows the budget rule.
