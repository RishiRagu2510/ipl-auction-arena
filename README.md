# AUCTION ARENA

A browser-based cricket strategy platform: run a live IPL mock auction with friends, play the squads you draft through a full 24-match IPL-style season, and play individual matches in 3D. Sign-in is required, and every league keeps its full history across seasons.

> **Status (20 December 2026): built through Phase 7 and running locally; not yet deployed.** Every task that needs no outside input is done (see `ROADMAP.md`). What is left waits for the owner's checks (`docs/owner-checks.md`), a lawyer, and a server.
>
> **Unofficial.** This project is not affiliated with or endorsed by the BCCI, the IPL or any franchise. It uses no official logos, team marks or player photographs.

## Table of contents

1. [What we are building](#1-what-we-are-building)
2. [Rules the game enforces](#2-rules-the-game-enforces)
3. [Tech stack](#3-tech-stack)
4. [Architecture](#4-architecture)
5. [Repository structure](#5-repository-structure)
6. [Getting started](#6-getting-started)
7. [How we will proceed: build plan](#7-how-we-will-proceed-build-plan)
8. [Testing and quality gates](#8-testing-and-quality-gates)
9. [Hosting, deployment and cost](#9-hosting-deployment-and-cost)
10. [Data, licensing and legal](#10-data-licensing-and-legal)
11. [Risks and open decisions](#11-risks-and-open-decisions)
12. [Contributing](#12-contributing)

---

## 1. What we are building

Four modules that feed each other.

| # | Module | What the player gets |
|---|---|---|
| 1 | **Live multiplayer IPL mock auction** | Season 1 is a mega auction. Later seasons are mini auctions with retentions, and a mega auction returns every 3 seasons. 2 to 10 humans plus AI bots bid live on the IPL 2027 auction pool plus every player in the current IPL squads (likely 500 or more), in the auction sets given in the data file. Server-controlled countdown, fair handling of simultaneous bids, increment slabs, overseas cap and a "maximum bid" meter that keeps enough purse to finish a squad. |
| 2 | **IPL-style tournament engine** | The drafted squads play a 24-match season: 10 teams in Table A and Table B (5 each), 20 league matches and 4 playoffs (the league length can be changed by the host). Playing XI plus 5 Impact Player substitutes, Super Overs, net run rate, Orange and Purple Cap races, and an automatic season that never stalls when someone goes offline. |
| 3 | **Live 3D cricket match center** | A 60 fps browser match played **live between two human owners**: one bats and the other bowls, ball by ball. Before each over the owners set their tactics and the bowling owner places the field; fielders then move automatically to the ball. Other league members can watch, and a match can be paused and continued in a later session. Broadcast camera, 3D stadium and pitch, animated players, aiming cone, shot-timing meter, crease slider and a live scoreboard. The server decides every ball. Fixtures against a bot franchise are simulated instead. |
| 4 | **Player data and base-rates pipeline** | Offline Python scripts that load and check the player and team files, and turn the real IPL ball-by-ball history into **league-wide base rates per phase** (never per-player ratings) so simulated scores look like real T20. Players start from owner-approved ratings for their role, which then change with each league's own results. |

### Player journey

1. **Sign in** with Google or an email code, and confirm you are 18 or older. Accounts are required, because your leagues and seasons are saved.
2. **Create a league** (it gets a room code and a password you set), or **join one with its room code and password**. The room code never expires and stays the same for every season. You can belong to several leagues, but you can be live in only one room at a time. A league has 10 franchises. Each is run by a person or by a bot, and the same owner keeps the same franchise from season to season.
3. **Season 1, mega auction:** every squad starts empty and you draft 18 to 25 players from the full pool, with a 10-second bid timer.
4. **Play the season:** set your Playing XI and Impact Player substitutes before each match, then simulate quickly or make tactical calls over by over. When both owners are human you can instead play the match live in 3D (both must agree). You set tactics and field placements, other league members can watch, and the match can be paused and continued later. The server decides every ball, and the result counts in the table like any other.
5. **Season ends:** the champion, awards and standings are written to your league history, and every player's rating is updated from how he played in your league.
6. **Season 2, mini auction:** squads carry over. Each owner keeps up to 6 players at fixed prices and releases the rest into the pool. Every unused slot becomes a Right to Match card (keep 3, get 3 cards).
7. **Season 3** is a mini auction too. **Season 4 is a mega auction** again, and the cycle repeats every 3 seasons.
8. **Browse your history** at any time: past squads, auction buys, results, trophies and each player's record in your league. Leagues stay separate: nothing is combined across leagues.

**Live sessions.** Everything runs in live sessions, like a room: the creator opens the room, owners join with the code and password, and the auction, the retention step and the matches run while people are present. The league has a text chat. A season can be paused and continued in a later session, and its state is saved. The creator can schedule a session, and members get reminders by email and web push. Playing asynchronously over days is not a goal for v1.

---

## 2. Rules the game enforces

All money is stored as **integer lakhs** (₹1 Cr = 100 lakh). Rules live in pure TypeScript packages (`rules`, `sim-engine`) so the server and the browser use identical logic.

### Seasons, retentions and the 3-season cycle

A league runs season after season. Season 1 is a mega auction, and a mega auction comes back every `megaEvery` seasons (default 3), so the kinds run MEGA, MINI, MINI, MEGA, MINI, MINI, MEGA and so on.

| | Mega auction (seasons 1, 4, 7...) | Mini auction (all other seasons) |
|---|---|---|
| Who is in the pool | Everyone, apart from retained players | Players released by their teams, players unsold before, plus newly added players |
| Retentions | **Season 1: none**, because nobody has a squad yet. **Every mega season: none.** Everyone goes back into the pool (owner decision, 26 December 2026; `docs/adr/0069`). | Up to **6 players** per franchise, at most 5 capped and 2 uncapped (your rule; a league setting can lower it). Retentions and RTM cards share this limit. |
| Price of a retained player | Nobody is retained | Fixed prices: capped ₹18 Cr, ₹14 Cr, ₹11 Cr, ₹18 Cr, ₹14 Cr in the order picked; uncapped ₹4 Cr. What the player was bought for does not matter |
| RTM | **None** (your rule: RTM is for mini auctions only) | Cards = 6 (the league's limit) minus players retained, so keeping 3 players gives 3 cards. A card lets a franchise name a price, the winning bid or more, for a player it released. League setting `rtm_in_mini` (default on). |
| Purse | ₹120 Cr in season 1, plus ₹5 Cr each season (editable), minus retained prices | Same formula, minus retained prices |
| Squad and overseas limits | 18 to 25 players, at most 8 overseas | Same |
| Overseas price cap | None | Optional rule: an overseas player cannot earn more than the lower of ₹18 Cr and the highest price paid at the last mega auction |

**Retentions are this game's own rule.** The official IPL works the other way round: teams retain players before a mega auction at fixed prices, and at a mini auction there is no cap on retentions apart from the 25-player squad and the purse (secondary sources; ipl.com's rules page could not be opened). Here a mega auction is a full reset, and the fixed prices make keeping a star in a mini season a real choice. Do not describe the game as following the official rule.

**The 3-season cycle** is also a game setting. The sources I found describe real mega auctions as held "every three or four years", and the last two were in 2022 and 2025, which is three years apart.

Reference implementation (in `shared/rules`), tested with `tsx`:

```ts
export type SeasonKind = 'MEGA' | 'MINI';

/** Season 1 is a mega auction, then one more every `megaEvery` seasons (default 3). */
export const seasonKind = (seasonNo: number, megaEvery = 3): SeasonKind =>
  (seasonNo - 1) % megaEvery === 0 ? 'MEGA' : 'MINI';

/** Fixed retention prices in lakhs (the official 2025 slabs), in the order capped players are kept. */
export const RETAIN_CAPPED_PRICES = [1800, 1400, 1100, 1800, 1400];
export const RETAIN_UNCAPPED_PRICE = 400;
export const MAX_RETENTIONS = 6;

export interface Pick { playerId: number; capped: boolean; lastPrice: number }
export interface RetentionRules { miniMaxRetentions: number; hasPriorSquads: boolean; rtmInMini: boolean; purse: number }

/** None in a mega season; the league's limit, at most 6, in a mini one. */
export const retentionLimit = (kind: SeasonKind, r: { miniMaxRetentions: number }): number =>
  kind === 'MEGA' ? 0 : Math.min(r.miniMaxRetentions, MAX_RETENTIONS);

/** Returns error codes and the purse (in lakhs) the retained players cost. */
export function checkRetentions(kind: SeasonKind, picks: Pick[], r: RetentionRules) {
  if (!r.hasPriorSquads && picks.length) return { errors: ['NOTHING_TO_RETAIN'], cost: 0 };  // season 1
  const errors: string[] = [];
  if (new Set(picks.map(p => p.playerId)).size !== picks.length) errors.push('DUPLICATE_PLAYER');
  if (picks.length > retentionLimit(kind, r)) errors.push('TOO_MANY_RETENTIONS');
  let cost = 0;
  if (kind === 'MINI') {
    const capped = picks.filter(p => p.capped), uncapped = picks.filter(p => !p.capped);
    if (capped.length > 5) errors.push('TOO_MANY_CAPPED');
    if (uncapped.length > 2) errors.push('TOO_MANY_UNCAPPED');
    cost = capped.slice(0, 5).reduce((s, _, i) => s + RETAIN_CAPPED_PRICES[i], 0)
         + uncapped.length * RETAIN_UNCAPPED_PRICE;
  }
  if (cost > r.purse) errors.push('PURSE_EXCEEDED');
  return { errors, cost };
}

/** RTM cards exist in mini seasons only. Retentions and RTM cards share the retention limit. */
export const rtmCards = (kind: SeasonKind, retained: number, r: RetentionRules): number =>
  kind === 'MINI' && r.rtmInMini ? Math.max(0, retentionLimit(kind, r) - retained) : 0;

/** Purse for a season, in lakhs: 120 Cr in season 1, plus 5 Cr per season (editable defaults). */
export const seasonPurse = (seasonNo: number, base = 12000, growth = 500) => base + growth * (seasonNo - 1);
```

Retention needs to know whether each player is **capped** (has played for India), so the data pipeline must supply an `is_capped` flag.

### Season details and edge cases

These were open or missing in the first draft. Each choice is a default that a league can change, and a change applies from the next season (a season keeps a frozen copy of its rules).

| Topic | Decision |
|---|---|
| **RTM** | Mini auctions only (your rule). Retentions and RTM cards share the retention limit of 6, so an owner who keeps 3 players gets 3 RTM cards. When a released player is won by someone else, the franchise that released him may take him back by naming a price (owner decision, 30 December 2026; `docs/adr/0079`): any whole lakh from the winning bid up to its maximum bid. The winning bidder answers once: he pays more, at least the next bid step above that price, and has the player; or he lets him go, and the holder buys at the price it named. Each step has the league's bid timer (10 s by default); no price named is a pass, and no answer lets the holder buy. A card is used only when the holder gets the player. Mega auctions have no RTM. League setting `rtm_in_mini` (default on). The official IPL does the opposite: RTM only at mega auctions. |
| **Purse** | `seasonPurse` as above. Every season starts from a fresh purse minus retained prices. Unspent money does not carry over, and a mega season does not reset the growth. `purse_base` and `purse_growth` are league settings. |
| **Player ratings** | Ratings start from the owner-approved default for the player's role (no real IPL history is used per player). After each season, the rollover updates every player's rating **for that league** from how he played in that league (see "Ratings after each season"). The new ratings are frozen when the next season is created, and past seasons never change. `ratings_version` in the season's ruleset records which ratings were used. |
| **New players each year** | A yearly import adds entrants and updates `is_capped` and `is_active` (retired players are removed from future pools). A player's capped status changes only through an import, never from play inside a league. |
| **Who is in a mini-auction pool** | Players released by teams, players who went unsold before and are still active, and new entrants. Nobody who is currently under contract is in the pool. In practice (owner decisions, 19 December 2026; `docs/adr/0034`): every active, visible catalog player not under contract in the league, including players outside the 2027 list; reserve-list players never (they only complete short squads). The creator starts each later auction with a button once the retention window has closed. |
| **Retention window** | Opens when the creator starts the next season in the live room and lasts `retention_minutes` (default 10) or until every owner has submitted. Picks stay hidden until the window closes, then all are revealed together. |
| **Owner misses the deadline** | `retention_default` (default `AUTO_TOP`): the owner keeps their highest-rated players who are worth their fixed price (judged as a bot would, `docs/adr/0071`), up to the cap and within purse and overseas limits; often that is few or nobody, and each unused place is an RTM card. The other value, `NONE`, releases everyone. |
| **Bots** | Keep players automatically, but only good value (owner review, 17 December 2026; `docs/adr/0013`): a bot keeps a player only if his fair price to it is at least his retention price, so bots sometimes keep fewer and earn RTM cards. They spend most of their purse (85–95% in the rules lab). In a live auction a bot raises after a random 1 to 2 second pause (owner decision), so people can join in; a person who takes over a bot's franchise bids from the next player on, and the bot hands back the same way. |
| **Retained players and limits** | They count toward the 25-player squad, the 8-overseas limit and the purse. A submission whose cost is more than the season purse is rejected with `PURSE_EXCEEDED`. |
| **Unsold players** | After the main sets there is an accelerated round for unsold players (`accelerated_round`, default on). Anyone still unsold stays in the pool for the next season. |
| **Squad below 18 after the auction** | The server first auto-fills with `FILL` contracts from real unsold players (highest rated first, within the overseas limit and the purse). Each costs what the bidding would have reached: just past the keenest other franchise's value, at most his new franchise's own value, and at least one bid step above base price while the purse allows; a tenth of the purse stays for trades (owner decision, 30 December 2026; `docs/adr/0080`). There is no reserve list (owner, 20 Dec 2026): the reserve step stays in the code and runs only if a reserve file is ever loaded. The "maximum bid" meter keeps ₹30 lakh back for every place still missing, so in practice every squad reaches 18. |
| **Still short after the fill** | The squad plays the season as it is, provided it can field a legal XI (11 players with at most 4 overseas); the room names each short franchise and how many it is missing, and it can fill up at the next auction (decision D1, owner, 20 Dec 2026; docs/adr/0061). Only if a squad cannot field an XI is the season held in `AUCTION`, naming it, and retried hourly. A franchise that can take no one does not stop the others filling. |
| **Contract length** | A contract lasts until the owner releases the player at a retention window, or until he is traded in a trade window. There is no mid-season release. |
| **Trade window** | After every season's auction, when two or more franchises have a human owner, the season waits in `TRADES` before the matches (owner decisions, 20 Dec 2026; docs/adr/0065). Trades are **player for player** (one or more on each side, no money) and **only between human owners**: bots never trade. An owner offers; the other owner **accepts or declines**, and the one who offered may withdraw until then; no creator approval. Each player **keeps his contract price**, so both purses change by the difference (a purse is the season purse less its players' prices). The server refuses a trade that would leave a squad below 18 or above 25 (a squad already short may swap but not shrink), with more than 8 overseas, a purse below zero, or unable to field 11 with at most 4 overseas, and checks again at acceptance. A completed trade voids other open offers with the same players; everyone sees completed trades, while open offers are seen only by the two owners. The **creator starts the season** ("Start the season"); if not, it starts by itself **48 hours** after the window opened, and open offers lapse. A traded player's contract has source `TRADE`; one from an earlier season ends and a new one starts, so history shows where he played. With fewer than two human owners there is no window. |
| **Owner away from the room during an auction** | The auction goes on by the server's clock; nobody bids for an absent human owner, so the purse is never spent without them; on return the room catches up and they bid again. Only the creator's Pause stops an auction (owner decision, 20 Dec 2026; docs/adr/0063). |
| **Owner leaves a league** | A bot takes the franchise and the history keeps the owner's name at the time. A vacant franchise is open to anyone who joins with the room code and password. |
| **Account deletion** | Required by the privacy rules. The user's name in history is replaced by "Former owner". Results, trophies and squads stay, because other owners' history depends on them. |
| **Table A and Table B** | The 10 franchises are split into two tables of 5 by a seeded draw when the season is created. The previous champion and runner-up are placed in different tables. The draw is stored in `season_groups` and shown in History. |
| **Room code** | Each league has one room code, made when the league is created. It never expires and is not tied to a season, so it works in season 1 and every season after. It stops working only if the league is deleted or the creator replaces it. |
| **Room password** | The creator sets it when creating the league. To join, a signed-in user enters the room code and the password. It is stored hashed, with the same password hashing as the sign-in library, and never in plain text or in logs. The creator can set a new password at any time (existing members are not affected). |
| **Joining is open any time** | While the league has a vacant (bot-run) franchise, anyone with the code and password can join, between seasons or during one. They take over a bot franchise, chosen by them if several are free (a join without a choice is refused with the list of free franchises, shown only after the password is right), and the takeover happens at a safe point: between auction lots, or between matches. A full league (10 owners) refuses new joins. |
| **Wrong code or password** | Both give the same "invalid room code or password" reply, so nobody can learn which codes exist. Defaults: 5 failed tries per account and room code in 15 minutes, then a 15-minute lock, plus a per-network limit: 50 failed tries in 15 minutes, then a 15-minute lock (many people in India share one IP address; an IPv6 network is its first 64 bits). Counters are kept in Valkey. |
| **One live room at a time** | One account can belong to many leagues (limit 10, a setting), with at most one franchise in each (`UNIQUE (league_id, owner_user_id)`). But an account can be live in only **one room at a time**: opening a second live room is refused with a message naming the first and a button to move there instead (`docs/adr/0097`), and a bot does not take over a live seat for someone who is busy elsewhere. Opening the same room in a second tab moves the seat to that tab. The live-seat lock is kept in Valkey. |
| **Leagues stay separate** | Nothing is combined across leagues. Each league has its own history, stats, ratings, chat and trophies. "My leagues" is only a list with links, status and a badge when another league needs you (a session starting, a retention step opening). |
| **Replacing the room code** | The creator can generate a new room code. The old code stops working at once, and members are not affected. Removing a member is a separate action that returns their franchise to a bot. |
| **Starting the next season** | Only the league creator can do it, and only after the previous season is `ARCHIVED`. |
| **Live sessions** | The game is played in live sessions, like a room. Timers are live defaults (retention 10 minutes, lineups 3 minutes, ready check 45 seconds). A season can be paused by the creator and continued later, and its state is saved. |
| **Matchdays** | Decided 19 December 2026 (P4-03). The creator starts the league stage's matches once; each matchday then runs on its own: lineups (3 minutes), a ready check (45 seconds), then that matchday's matches. A step ends early once every human owner playing that matchday has submitted or is ready, and at once when no human plays. The creator can pause and continue. An owner who submits no lineup gets their last submitted lineup of the season if it is still valid, else the AI's; an owner not ready is covered by the AI for that match. Captain and wicketkeeper are labels that do not change the simulation, and any XI player may keep. |
| **Bid timer** | Default 10 seconds, reset to the full time on every bid. The host can change it (`bid_timer_seconds`, 5 to 60). |
| **Season 1 player pool** | The 2027 auction pool plus every player in the current IPL squads, supplied by you as a data file (see section 10). |
| **Inactive creator** | If the creator has not signed in to the league or joined a live session for 14 days, leadership passes to the member who attended the most sessions in the last 30 days, and the league sees a notice. The old creator becomes a normal member. |
| **Chat** | Each league has a text chat in its room. Defaults: messages up to 300 characters, one message per second per user, a profanity filter, a Report button, and the creator can mute or remove a member. Messages are kept for 30 days and then deleted. Moderation must be in place before public launch. |
| **League stage length** | Default 4 matches per team (20 in total). The host can choose two meetings per pair instead (`group_meetings` 2: 8 matches per team, 40 in total) when creating the league. |
| **Live 3D matches** | Only between two human-owned franchises, and **both owners must accept** at the ready check (confirmed), otherwise the match is simulated. Full 20-over matches only: there is no shortened 3D option, because net run rate needs full matches. The server decides every ball and the result counts in the league table like a simulated one. |
| **3D tactics and field** | Both owners can change tactics, and the bowling owner places the field. Before each over there is a short setup window (30 seconds, a planning value): the bowling owner picks a field preset (attacking, balanced, defensive, death overs, spin) or drags fielders by hand, and sets the bowling plan for the over; the batting owner sets batting intent. Between balls a one-tap preset change is allowed. The server rejects illegal fields with the reason, starting with the circle limits of the playing conditions (at most 2 fielders outside the 30-yard circle in overs 1 to 6, at most 5 after); the full list of field restrictions still has to be written. Fielders move automatically to the ball, and where they stand changes how often shots are stopped or caught. |
| **3D pause and resume** | Either owner can ask for a short pause (it starts at the end of the current over, twice per innings, up to 2 minutes). To **save and continue in a later session**, the owner asks and the other owner accepts; the match is then saved at an over end. The saved state is the seed, lineups, tactics and ball log, so the match can be rebuilt exactly. When both owners are back in the room and press ready, it continues from the saved ball. The league cannot move past that fixture until it is finished. If a match has been paused for more than 14 days (a planning value), the creator may let the simulator finish it from the saved state. |
| **Spectators** | Members of the league who are not playing can watch a live 3D match. The spectator feed is read-only, receives each ball only after it is released, so it never shows a bowler's hidden pick, and is never available to anyone outside the league. |
| **Scheduled sessions and reminders** | The creator can schedule a session (date, time and a short note). Members see it in their own time zone and get reminders by **email** 24 hours and 15 minutes before, and by **web push** (PWA) 15 minutes before if they allowed it. Each member can switch email or push reminders off. SMS is not in v1: it needs a paid provider, and I have not checked India's current sender and template registration rules for SMS. On iPhone, web push works only for an installed PWA. Reminders never contain the password. |
| **Moderation** | Chat reports go to a review queue on the admin page. League creators can mute or remove people in their own league. An admin can hide messages and ban accounts (an account-wide admin mute is not in v1; owner decision, 18 December 2026). A banned account cannot sign in, and its franchise goes to a bot. |
| **Admin page (v1, minimal)** | Limited to an allow-list of admin accounts (the emails in `ADMIN_EMAILS`) whose sign-in is under 12 hours old. It has four tools: import the player data files with a preview before applying; review chat reports; ban or unban an account; and remove or replace a player's name quickly (the app then shows a placeholder such as "Player 1234"). Every admin action is written to an audit log. |
| **Quick match** | Hand cricket over 5 overs a side between two squads of the league, against the computer or a friend, once the auction is over. It never counts: not in the table, the statistics, the ratings or the head-to-head record, and it is not stored (`docs/adr/0072`). |
| **Tournament match in 3D** | At the ready check an owner chooses 3D, hand cricket or a quick simulation. In 3D: 5 overs a side, 10 wickets, against the computer or, if both choose it, another owner. The server works out every ball; only the moment of a swing comes from the player's device. It counts fully; net run rate takes an all-out side as having faced its 5 overs. It begins with a called toss; after a wicket the batting side chooses who comes in; the Impact Player comes on under the usual rules; an owner can pause it (30 minutes against the computer, 5 between owners) (`docs/adr/0110`, `0112`). |
| **Match in 3D (timing)** | 2 overs a side with the two auction squads, against the computer, in the *Quick match* tab next to hand cricket: in 3D, hit left or right as the ball arrives, drag a cursor to where the ball is to pitch, choose one of the bowler’s own balls (swing, off or leg spin) and stop a speed meter to bowl; over its line is a no-ball, and the next ball a free hit. It runs on the player's device, counts for nothing and is not stored; it must move to the server before it counts (`docs/adr/0086`, `0087`, `0088`, `0089`, `0090`, `0091`, `0092`, `0093`, `0094`, `0095`, `0096`, `0098`, `0099`, `0100`, `0101`, `0102`, `0103`, `0104`, `0105`, `0106`, `0107`, `0108`, `0109`, `0110`, `0111`, `0112`). |
| **Match predictions** | Every member may pick the winner of a match before it starts, for points only: 1 in the league stage, 2 in the playoffs. Picks are hidden until the match starts; in your own match you can only back your own team. A leaderboard for the season, and the best predictor on the awards card. They change nothing else (`docs/adr/0074`). |
| **The season's story** | Shown, never decisive: what each team still needs for the playoffs (certain only when no results left can change it), runs an over, partnerships and the turning point of each match, milestones (fifties, hundreds, five wickets, hat-tricks), and the team of the season by MVP points (`docs/adr/0075`). |
| **Usage analytics** | First-party events stored in our own database, with a pseudonymous user id and no IP address, chat text or room password. A fixed event list (sign-up, league created or joined, session scheduled or started, auction started or finished, retention submitted, match played in simulated or 3D mode, match paused, errors). Shown on a simple admin dashboard. It is **opt-in** (an unticked box at first sign-in and a switch in Settings, which a lawyer should confirm), kept for 12 months, and never shared or used for advertising. Withdrawing consent deletes the person's past events (owner decision, 19 December 2026; `docs/adr/0035`). The pseudonym is a random code drawn at consent, not a hash of the user id, so nothing links back once it is dropped. Error and performance monitoring is separate and always on. |
| **Terms and privacy** | Plain-language drafts are in `TERMS_OF_USE_DRAFT.md` and `PRIVACY_POLICY_DRAFT.md`. They need review by a lawyer before launch. Acceptance of the terms (with a version) is recorded at sign-up. |

**Planned API for leagues, seasons and history** (all require sign-in; every path below sits under `/api`, next to sign-in at `/api/auth`, so the web app's own page addresses never clash with the API):

| Method and path | Purpose |
|---|---|
| `POST /leagues` | Create a league with a name, a password and the creator's franchise (the other nine start as bots); returns the room code |
| `POST /leagues/join` | Join with `{ roomCode, password }`; optional `franchiseId` if several are free |
| `GET /me/leagues` | All leagues of this account, with season, status and anything waiting for the user |
| `POST /leagues/:id/leave` | Leave a league; a bot takes the franchise |
| `POST /leagues/:id/seat` | Members: a short-lived seat token to enter the league's live room over the WebSocket (`room.enter`, with the last event seen to resume after a drop) |
| `PUT /leagues/:id/password`, `POST /leagues/:id/room-code/rotate` | Creator only: set a new password; replace the room code |
| `DELETE /leagues/:id/members/:userId` | Creator only: remove a member |
| `POST /leagues/:id/sessions`, `GET /leagues/:id/sessions`, `DELETE /leagues/:id/sessions/:sessionId` | Creator: schedule or cancel a session; members: list the upcoming ones |
| `PUT /me/notification-preferences`, `POST /me/push-subscriptions` | Switch email or push reminders on or off; register a browser for web push |
| `PUT /me/analytics-consent` | Give or withdraw consent for usage analytics |
| `POST /matches/:id/pause`, `POST /matches/:id/save`, `POST /matches/:id/resume` | Short pause; save for a later session (the other owner must accept); continue |
| `GET /admin/reports`, `POST /admin/reports/:messageId/hide` or `/dismiss`, `GET /admin/users?q=`, `POST` and `DELETE /admin/users/:id/ban`, `GET /admin/players?q=`, `POST /admin/players/:playerId/hide`, `/rename` or `/restore`, `POST /admin/imports` (upload players.csv or teams.csv: a preview), `POST /admin/imports/:importId/apply`, `GET /admin/audit` | Admin only (built in P1-14; docs/adr/0027): report queue, bans, hide or rename a player, data import, audit log |
| `GET /leagues/:id`, `PATCH /leagues/:id/settings` | League details and settings (creator only) |
| `GET /leagues/:id/squads` | Members: every franchise's purse, squad size, overseas count and players with price and source; during the auction it includes this auction's sales so far (built in P1-12) |
| `POST /leagues/:id/seasons` | Creator: create the next season once the current one is archived (kind from `seasonKind`, purse from `seasonPurse`, a frozen ruleset; squads carry over; the season opens in retention). Built in P2-01 |
| `POST /leagues/:id/seasons/finish` | Creator: simulate every match of the current season still to play (owners away covered by the AI, tactical matches finished in Instant mode); the table, champion and awards are written and the season archived. Replaced "End season without matches" in P4-07 (owner decision, 19 December 2026) |
| `GET /seasons/:id/retention` | Members: the window (open or closed, deadline, limits, season purse), how many owners have submitted, my squad with last prices, my own picks, and everyone's picks once revealed. Built in P2-02 |
| `PUT /seasons/:id/retention` | Owners: submit or change picks until the window closes, checked by `checkRetentions` and against the owner's own squad (`NOT_IN_SQUAD`). The window closes as soon as every human owner has submitted. Built in P2-02 |
| `GET /seasons/:id/matches` | Members: the league stage now (matchday, step, deadline, how many owners playing have submitted or are ready), my fixture, squad and lineup, and every result so far. Built in P4-03 |
| `POST /seasons/:id/matches/start`, `/pause`, `/resume` | Creator: start the league stage's matches once (matchdays then run on their own: lineups, ready check, matches); pause keeps the step's time left. Built in P4-03 |
| `GET /seasons/:id/live/:matchNo`, `PUT /seasons/:id/live/:matchNo/call` | Members: a match played over by over as it stands; its owners: the current window's calls (intent, bowler, Impact swap or HOLD at the break), refused if late (`CALL_CLOSED`) or not allowed (`CALL_REFUSED`). Built in P4-05 |
| `PUT /seasons/:id/lineup`, `POST /seasons/:id/ready` | Owners playing on the matchday: submit the XI in batting order, up to 5 Impact substitutes, captain and keeper (checked by `lineupErrors`); press Ready in the ready check. A step ends early once every owner playing has acted. Built in P4-03 |
| `GET /leagues/:id/history/seasons` | List past seasons with champions |
| `GET /seasons/:id/table` | Members: Table A and B (P, W, L, NR, points, NRR, qualified), playoff seeds and bracket, champion and runner-up, the Orange and Purple Cap races (top 5, holders; ties: strike rate, economy, then shared). Built in P4-04 |
| `GET /seasons/:id/awards`, `/squads`, `/auction` | One season's awards, squads and auction results |
| `GET /seasons/:id/scorecard/:matchNo` | Members: a played match's scorecard and ball-by-ball, from the database or, once the season is archived, its archive file. Built in P4-08 |
| `GET /leagues/:id/trophies` | Members: the trophy cabinet: every archived season's awards and titles by franchise. Built in P4-08 |
| `GET /leagues/:id/players` | Members: every player who has played in the league, with his Arena totals and latest team. Built in P5-03 |
| `GET /leagues/:id/players/:playerId/career` | Members: a player's career inside the league: Arena record by season (the season being played included and marked), team, price and how he came each season, his awards. Built in P5-03 |
| `GET /leagues/:id/head-to-head` | Owner versus owner records |
| `GET /seasons/:id/predictions`, `PUT /seasons/:id/predictions/:matchNo` | Members: matches to predict, the picks of those that started and the leaderboard; make or change a pick |
| `GET /seasons/:id/highlights` | Members: the playoff race, milestones and the team of the season |

WebSocket events for retention: `retention.opened`, `retention.submitted` (count only, no picks), `retention.closed` and `retention.revealed`. Quick reactions use `react` and `reaction` (not stored; `docs/adr/0071`). Quick matches use `quick.update` and `/leagues/:id/quick` (not stored; `docs/adr/0072`). Chat uses `chat.send`, `chat.message`, `chat.deleted`, `chat.muted` and `chat.unmuted` on the room WebSocket, with `GET /leagues/:id/chat` (the latest 50, oldest first, `?before=` for older), `POST /chat/:id/report` (a reason: abuse, hate, sexual content, spam or other, plus an optional note), and the creator's `GET` and `POST /leagues/:id/mutes` (10, 60 or 1,440 minutes, or `null` for until unmuted) and `DELETE /leagues/:id/mutes/:userId` (built in P1-13; docs/adr/0026). Live 3D matches add `match.field_set`, `match.tactics_set`, `match.paused`, `match.saved`, `match.resumed` and `spectator.joined`. Auction events follow as before.

### Player stats shown while bidding

Every lot shows the player's **Arena record**: his numbers from matches played in this league. In season 1 it is empty and says "No Arena matches yet". From season 2 on, owners bid with real numbers from their own league. **Real IPL statistics are not shown anywhere in the app.** Real IPL history is used only inside the data pipeline, to compute the starting ratings.

**What the lot screen shows.** A stats panel next to the bid controls with two tabs:

1. **This league:** career totals. Batters: matches, runs, average, strike rate, highest score, fours, sixes, 50s and 100s. Bowlers: overs, wickets, economy, best bowling, 4 and 5-wicket hauls and maidens. Fielders: catches, stumpings and run-outs. A player shows the parts that apply to his role.
2. **By season:** one row per season with the team he played for.

Nothing is guessed or filled in. Super Overs are not counted.

**How it stays fast.** Averages, strike rates and economy are worked out in the app from stored counts, with a dash when the divisor is zero. When a lot opens, the server sends a small stats summary (about 2 KB) inside the `lot.opened` event, and the client preloads the summary of the next 3 lots, so the panel never delays a bid. Every owner sees identical numbers during a lot.

**Frozen per season.** Stats update after each match and are fixed at the season rollover. Built in P5-01 (docs/adr/0049): written in the transaction that stores each match; `statsAsOf` set when the season is archived; no fielding figures (owner decision, 19 December 2026: the simulator names no fielders). A season stores `stats_as_of` in its ruleset, and a past season's auction history never changes.

### Ratings after each season

*Decided by the owner on 17 December 2026; this replaces the earlier design that started from each player's real IPL record. Changed by the owner on 19 December 2026 after the 20-season simulation (P5-04, `docs/adr/0052`): players are compared within their role, and 20% of the adjustment is given back each season. K and the limits are unchanged.*

**No player's rating comes from his real IPL history.** Real statistics are never used per player, in the app or in the simulator. The real ball-by-ball history (Cricsheet) is used only for league-wide base rates (see below).

**Two inputs decide a player's rating in a league:**
1. **His starting value (the anchor).** Every player starts from the default for his `role` in `players.csv` (BAT, WK, AR, PACE, SPIN): one `bat` and one `bowl` value per role, with `vs_pace` and `vs_spin` equal to `bat`. **Approved 17 December 2026** (`docs/adr/0010`, `data/out/role-ratings-v1.json`): BAT and WK 53 bat / 13 bowl, AR 51 / 40, PACE and SPIN 34 / 55. Approved model strengths, in parts per thousand per point of edge: boundary 27, wicket 10, dot 0. A player who enters the pool in a later season (added through the admin players import) starts the same way.
2. **How he plays in your league (the league adjustment).** After every season, his stats in your league's matches move a small, capped adjustment up or down.

**His rating in your league is the starting value plus the league adjustment**, kept between 0 and 99. In season 1 every adjustment is 0, so players of the same role are rated alike, and results come from squad make-up, tactics and the seeded simulation.

**League-wide base rates.** The simulator needs to know how often a ball is a dot, a single, a four, a six, a wicket or an extra in the powerplay, middle and death overs. These rates are worked out from the Cricsheet IPL ball-by-ball files as totals over all matches, never per player, and they keep simulated scores in a believable T20 range.

**The update, for each player at the season rollover:**
- **Which balls count:** every ball in the league's matches and playoffs, whether the match was simulated or played live in 3D. Super Over balls are excluded.
- **What is measured:** batting uses runs per ball and balls per dismissal; bowling uses runs conceded per ball and balls per wicket. Each is compared with the average, that season, of the players who share his starting value (BAT with WK, AR, PACE with SPIN). That average stands for the starting value, and the simulator's calibration table turns the result into an implied rating (the rating that would give that output in the simulator). Comparing with the whole league instead made specialist bowlers slide every season and scores creep upward (`docs/adr/0052`).
- **How much he moves:** the weight is `balls / (balls + K)`, so a small sample barely counts. Starting values: K = 300 balls faced for batting and 240 balls bowled for bowling. A player with fewer than about 30 balls faced or 24 balls bowled does not change.
- **Pull:** first, 20% of the old adjustment is given back (rounded toward zero): `kept = old_adjustment − trunc(old_adjustment × 20 / 100)`. This lets luck fade, so the spread of ratings levels off instead of growing season after season.
- **Step:** `new_adjustment = kept + clamp(round(weight × (implied − start − kept)), −5, +5)`. One season's step never exceeds 5 points.
- **Total limit:** the league adjustment stays within ±15 points of the starting value (`max_league_adjustment`, a setting). Because every player of a role starts from the same value, this also means two players of the same role can differ by at most 30 points.
- **Other ratings:** the `bat` rating is updated from batting stats and `bowl` from bowling stats. `vs_pace` and `vs_spin` shift with the `bat` adjustment. Splitting the update by pace and spin, using the league's own balls (each bowler's style is known from `players.csv`), is a later improvement.
- **Freezing:** the new ratings are written to `league_player_ratings` and frozen when the next season is created, in the same step. Past seasons never change (the database refuses updates). `ratings_version` in the season's ruleset records which role starting values were used.
- **Who uses them:** the simulator, AI lineups, bot bids, bot retentions, AUTO_TOP and the squad fill (owner decision, 19 December 2026; `docs/adr/0053`). Owners never see ratings, only the Arena record.

**Why a starting value plus an adjustment, and not one number:** the simulator produces the results from the ratings, so ratings that follow only the league's results could drift toward luck and spread out over many seasons. Keeping the starting value as an anchor and capping the adjustment limits this. The 20-season simulation (P5-04, `docs/adr/0052`) checked this: with the within-role comparison and the 20% pull, the spread levels off by season 10 and stays level to season 40, under 1% of players reach ±15, and first-innings scores settle within 4% of real IPL.

### Auction

| Rule | Default |
|---|---|
| Purse | ₹120 Cr in season 1, plus ₹5 Cr each season (both editable). Retained players' prices are deducted from it. |
| Squad size | Minimum 18, maximum 25 |
| Overseas players | Maximum 8 in the squad |
| Minimum base price | ₹30 lakh (configurable) |
| Bid increments | Below ₹1 Cr: ₹5L. ₹1 to 2 Cr: ₹10L. ₹2 to 5 Cr: ₹20L. ₹5 Cr and above: ₹25L (a simulator default, since real auctioneers have discretion) |
| Maximum bid | Purse minus ₹30L for every slot still needed to reach 18 players after winning the current player |
| Lot order | Capped sets first, in the data file's `auction_set` order, then uncapped sets (set codes starting with U), in the same order (owner decision, 20 December 2026; `docs/adr/0060`). Within a set, players are drawn in a random order from the season's seed, which is stored so the order can be reproduced. |
| Between lots | 3 seconds after a player is sold or goes unsold before the next comes up (`lot_gap_seconds`, 0 to 30). |
| Timer | Server-owned deadline, **10 seconds by default**, reset to the full time by every bid. "Going once" at 6 seconds left and "going twice" at 3 seconds left. The host can change it for the league (5 to 60 seconds). |
| Skipping | The creator can **skip the rest of a set** or **skip to the tournament**, after confirming. The creator can also skip just the player on the block. The bots first finish their bidding on him at once, so he goes for what he would have fetched, not the price at that moment (owner decision, 30 December 2026; `docs/adr/0080`); then he closes as usual (sold, with an RTM offer if one applies, or unsold). Skipped players count as unsold: after a skipped set they come back in the unsold round; after a skip to the tournament there is no unsold round. Either way they can fill short squads. Not while paused; no set skip in the unsold round (owner decisions, 20 December 2026; `docs/adr/0064`). |
| Right to Match (RTM) | Mini auctions only. Cards = retention limit (6) minus players retained. See "Season details and edge cases". |

### Tournament (the league format is this game's own; match rules follow the official TATA IPL 2026 playing conditions)

| Rule | Implementation |
|---|---|
| Format | 10 teams in **Table A and Table B**, 5 teams each. Each team plays the other 4 teams in its own table once: 4 matches per team, 10 per table, **20 league matches** in total. They are played over 5 rounds, with one team resting in each round of a table. A team plays at most once per matchday and has 2 home and 2 away matches. Teams never meet teams from the other table in the league stage. |
| Playoffs | The **top 2 of each table qualify** (4 teams). The two table winners are seeds 1 and 2, and the two runners-up are seeds 3 and 4; within each pair, the order is by the table order below, compared across the two tables. Then, as in the IPL: Qualifier 1 (#1 v #2), Eliminator (#3 v #4), Qualifier 2 (loser of Q1 v winner of Eliminator), Final. Total with the league stage: 24 matches. |
| Playoff matchdays | Decided 19 December 2026 (P4-04): 3 matchdays after the league stage, run like league matchdays (lineups, ready check): Qualifier 1 and the Eliminator; Qualifier 2; the Final. The higher seed is the home side. After the Final the season is complete and is archived at once with the champion and runner-up. |
| Tactical match center | Decided 19 December 2026 (P4-05): at the ready check an owner chooses *Play over by over* or *Simulate quickly*. Before each over there is a 20-second call window: the batting side's intent (defend, normal, attack), the bowling side's bowler, either side's Impact swap; anything not called is the AI's, and the window ends early when every tactical owner has confirmed. The matchday waits for tactical matches (finished in Instant mode after 42 windows plus a minute). |
| Most Sixes and MVP | Decided 19 December 2026 (P4-06): Most Sixes, equal sixes to fewer balls faced, then shared. MVP on the IPL's weights: 3.5 a wicket, 3.5 a six, 2.5 a four, 1 a dot ball bowled (no catches: the simulator names no fielders); ties shared. |
| Season archive | Decided 19 December 2026 (P4-06): a gzip file per season (every match's ball-by-ball, the tactical calls, the auction ledger) through a storage interface, a local folder (`ARCHIVE_DIR`) until R2 is set up (without it no file is written and the ball-by-ball stays in PostgreSQL, `docs/adr/0073`); checked by SHA-256; then the ball-by-ball leaves PostgreSQL. The ledger's rows stay. |
| Orange and Purple Caps | Most runs and most wickets over the league stage and the playoffs, Super Overs excluded. Decided 19 December 2026: equal runs go to the higher strike rate, equal wickets to the better economy; still level, the cap is shared. |
| Points | Win 2, no result 1, loss 0. A tie goes to a Super Over. |
| Table order (inside each table) | Points, then wins, then net run rate, then wickets per fair ball, then a seeded draw of lots. The official text has no head-to-head step, so head-to-head is an optional setting, off by default. |
| Net run rate | An all-out side counts as having faced the full 20 overs, both for its own run rate and for the opposition's run rate against it. Balls are stored as integers (`19.4` is 118 balls). No-result matches and Super Overs are excluded. |
| Playing XI | 11 players plus up to 5 named Impact substitutes, captain and wicketkeeper chosen |
| Overseas cap | At most 4 overseas players in the XI, and an overseas Impact Player can come on only if the starting XI has 3 or fewer |
| Impact Player | One swap per team, only at an innings break, at the start of an innings, at an over end, after a wicket or when a batter retires hurt. The replaced player cannot return. The substitute can bat anywhere and bowl a full 4 overs. In hand cricket too (`docs/adr/0081`), where the owner may also change the order of his batters still to come at any time. |
| Stars, ball by ball | Owner decision, 30 December 2026 (`docs/adr/0085`). In a match played as hand cricket a team's 3 dearest players are stars, and so are at most 2 others in form (at least 2 of their latest 3 matches in this league, averaging 35 runs or 2 wickets). Each star has one bonus a match: a batter's or keeper's first out does not count; a bowler has one danger ball, when his number and those beside it are all out; an all-rounder has whichever comes first. Simulated matches use ratings and have no stars; quick matches have only the 3 dearest. |
| Match conditions | 20 overs, Powerplay 1 to 6, maximum 4 overs per bowler, no consecutive overs by one bowler, wides, no balls with a free hit, byes and leg byes |
| Super Over | Team that batted second bats first; each side uses 3 batters and 1 bowler; a dismissed batter cannot bat in a later Super Over and a bowler cannot bowl consecutive ones; repeated until there is a winner |
| Not modelled | Rain and DLS, over-rate penalties, DRS, time-outs, concussion replacements |

---

## 3. Tech stack

One language (TypeScript) covers the browser, the server, the simulation and the shared contracts. Versions were checked in December 2026; pin exact versions in `package.json`.

| Layer | Choice | Why |
|---|---|---|
| UI framework | React 19.3 with React Compiler | The 3D ecosystem is React-first |
| Language | TypeScript 7 (fall back to 6.0 if tooling lags) | Shared types everywhere |
| Build | Vite 8 | Fast builds, simple code splitting; no server rendering needed |
| Routing | React Router 8 (library mode, lazy routes; 7 at design time, 8.5 is current) | The 3D chunk loads only on the match route |
| State | Zustand 5 (client), TanStack Query 5 (server) | Small, and works outside React for the HUD bridge |
| Styling | Tailwind CSS 4, Radix UI, lucide-react | Accessible primitives, no runtime cost |
| Phone install (PWA) | vite-plugin-pwa (Workbox service worker and web app manifest; version not checked) | Installable from the browser with no app store. Live rooms need the network, so offline play is not a goal. |
| Chat | Messages over the same WebSocket, the `allprofanity` filter (English, Hindi in Devanagari and Roman script, Bengali, Tamil, Telugu; filtered words are masked, real player and team names never are), rate limits in Valkey | Moderation is built in from the start |
| Reminders | Web Push through the PWA service worker (`web-push` 4, VAPID keys in `.env`), plus the same email service, sent by a worker job every minute | No SMS in v1. Chosen 19 December 2026 (`docs/adr/0039`). |
| Analytics | Our own `analytics_events` table and a small admin dashboard | No third-party tracker, so no data leaves the platform |
| 3D | three.js 0.187 (WebGL 2), @react-three/fiber 9.8, drei 10 | Smallest serious option; WebGPU only behind a flag |
| Characters and assets | glTF 2.0 `.glb`, Mixamo-compatible rig, glTF-Transform (Meshopt, KTX2) | Native three.js format, small downloads |
| Ball physics | Custom deterministic fixed-step code (`cricket-physics`) | Tiny. The server runs it for every ball of a live 3D match, and clients animate the ball path the server sends. Rapier is the fallback. |
| Backend runtime | Node.js 26 LTS | Same language as the client |
| API | Fastify 5.12, Zod 4.6, OpenAPI 3.1 | One schema gives validation, types and docs |
| Real time | `ws` with our own versioned protocol | Keeps sequence numbers, resync and the arbiter under our control Also carries live 3D matches: deliveries are scheduled ahead and inputs are timestamped, so WebRTC is not needed. |
| Database | PostgreSQL 18, Drizzle ORM 0.45 | Constraints and triggers enforce the ledger and overseas rule |
| Cache, locks, streams | Valkey 9.2 (BSD licence) | Atomic Lua scripts decide each bid |
| Jobs and deadlines | pg-boss | Jobs are written in the same transaction as the state change |
| Event bus | Outbox table relayed to Valkey Streams; NATS JetStream later | No new infrastructure at launch |
| Auth | Better Auth with **sign-in required**: Google and email one-time code. Seat tokens are issued to the signed-in user, one per room, and say which room a connection may enter; an account is still live in only one room at a time. | Self-hosted, no per-user fee, and history needs real accounts |
| Email | Any provider over SMTP (`nodemailer` 10, one `SMTP_URL` and `EMAIL_FROM` in `.env`) for sign-in codes and reminders | Needed from day one now that guest play is removed. Decision D5, 19 December 2026: generic SMTP, so the provider can change without code changes (`docs/adr/0039`) |
| Data pipeline | Python 3.14, uv, Polars, DuckDB, Pydantic, scikit-learn | Fast, reproducible |
| Monorepo | pnpm workspaces and Turborepo | Cached builds |
| Quality | Biome, Vitest, fast-check, Playwright, and a Node load runner (`tools/load`; k6 could not be installed in the build workspace, owner decision 18 December 2026) | Unit, property, end-to-end and load tests |
| Observability | OpenTelemetry metrics to Grafana Cloud, Pino logs through Grafana Alloy, Sentry | Dashboards, alerts and scrubbed browser errors (`infra/monitoring`, docs/adr/0058); tracing added only if metrics cannot explain a slow path |
| Containers and CI | Docker (`node:26-slim`), Caddy, GitHub Actions | One image, three process roles |
| Hosting | Cloudflare (DNS, CDN, R2, WAF) plus DigitalOcean Bangalore | Closest India region, simple pricing |

### Is it free?

All libraries, frameworks and tools above are free and open source, apart from optional paid plans (see below). Hosting, a domain name, email delivery for sign-in codes (most providers have a free tier that should cover a beta, though I have not checked current limits), optional paid monitoring, and art or animation work cost money. See [section 9](#9-hosting-deployment-and-cost).

---

## 4. Architecture

We start as a **modular monolith** with a **single code-split SPA**, and build the seams so it can split into services later without a rewrite.

```mermaid
flowchart LR
  subgraph Browser["Browser (one SPA, code-split)"]
    Shell["Shell: routing, auth, layout"]
    AUI["Auction UI"]
    TUI["Tournament UI"]
    G3D["3D Match chunk: R3F + MatchRuntime"]
    SDK["Generated API client and WS client"]
  end
  subgraph Edge["Edge"]
    CDN["Cloudflare CDN and WAF"]
    R2[("R2 object storage: GLB, KTX2, JS chunks")]
  end
  subgraph Backend["Modular monolith (Node 26, Fastify)"]
    API["REST API and OpenAPI"]
    WS["Realtime gateway (ws)"]
    subgraph Modules["Modules"]
      ID["identity"]
      AU["auction"]
      TO["tournament"]
      MS["match-session"]
      CA["catalog and ratings"]
      LG["league, seasons, history"]
    end
    WK["Workers: sim-worker, timers"]
  end
  subgraph State["State and messaging"]
    VK[("Valkey: Lua arbiter, pub/sub, streams")]
    PG[("PostgreSQL: schema per module, ledger, outbox")]
    Q["pg-boss job queue in PostgreSQL"]
  end
  subgraph Offline["Offline data pipeline"]
    PY["Python: Polars, DuckDB"]
    PQ[("Parquet and ratings JSON")]
  end
  OBS["OpenTelemetry to Grafana, Sentry"]

  Shell --> AUI
  Shell --> TUI
  Shell -. lazy import .-> G3D
  AUI --> SDK
  TUI --> SDK
  G3D --> SDK
  Browser -->|static assets| CDN
  CDN --> R2
  SDK -->|HTTPS| API
  SDK <-->|WSS| WS
  API --> ID
  API --> TO
  API --> CA
  API --> LG
  WS --> AU
  WS --> TO
  WS --> MS
  AU -->|EVALSHA bid and close| VK
  AU --> PG
  TO --> PG
  MS --> PG
  ID --> PG
  CA --> PG
  LG --> PG
  VK -->|fan-out| WS
  PG -->|outbox| Q
  Q --> WK
  WK --> TO
  WK --> AU
  PY --> PQ
  PQ -->|admin import| CA
  Backend -.-> OBS
  Browser -.-> OBS
```

### Leagues, seasons and history

Sign-in is required so that a league's seasons can be saved and shown again later.

**Concepts.** A **league** is a persistent group with 10 franchises. Each franchise has an owner (a signed-in user) or is run by a bot. A league has numbered **seasons**. Each season has one auction (Phase 1's `rooms`) and one tournament (Phase 2's `tournaments`), and both gain a `season_id`. Players belong to franchises through **contracts** that last across seasons.

```mermaid
stateDiagram-v2
    [*] --> SETUP
    SETUP --> AUCTION : season 1 has nothing to retain
    SETUP --> RETENTION : later seasons
    RETENTION --> AUCTION : window closed, then the creator starts it
    AUCTION --> TRADES : squads valid, two or more human owners
    AUCTION --> LEAGUE_STAGE : squads valid, fewer than two human owners
    TRADES --> LEAGUE_STAGE : the creator starts the season, or 48 hours pass
    LEAGUE_STAGE --> PLAYOFFS : 20 league matches done
    PLAYOFFS --> COMPLETE : final played
    COMPLETE --> ARCHIVED : awards and history written
    ARCHIVED --> SETUP : next season created
```

**What happens at the end of a season (the rollover):**

1. Write the final table, awards (champion, runner-up, Orange Cap, Purple Cap, most sixes, MVP) and each player's season stats to history tables.
2. Archive the ball-by-ball data and the auction ledger as a compressed file in R2, and keep summaries in PostgreSQL.
3. Create the next season: its kind comes from `seasonKind`, its purse from `seasonPurse`, and a frozen copy of the rules.
4. Open the retention window. Owners pick players to keep. Everyone else's contract ends and the player joins the pool. Bot franchises pick retentions automatically.
5. Run the auction. The tournament then starts with the new squads.

**The season end (P4-04 to P4-07):** after the Final the season is COMPLETE; a job writes the champion, runner-up and awards, archives the ball-by-ball and sets ARCHIVED; the creator then starts the next season. During the matches the creator may instead have the rest simulated at once (*Simulate the rest*, owner decision 19 December 2026). The temporary *End season without matches* of phases 2 and 3 was removed in P4-07.

Tables, executed on PostgreSQL (PGlite) against stubs of `users`, `franchises`, `players`, `rooms` and `tournaments`:

```sql
CREATE TABLE leagues (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id),
  room_code char(8) NOT NULL UNIQUE,                      -- never expires; the same code for every season
  join_password_hash text NOT NULL,                       -- hashed, never stored or logged in plain text
  mega_every smallint NOT NULL DEFAULT 3 CHECK (mega_every >= 2),
  mini_max_retentions smallint NOT NULL DEFAULT 6 CHECK (mini_max_retentions BETWEEN 0 AND 10),  -- the rules never allow more than 6
  rtm_in_mini boolean NOT NULL DEFAULT true,
  retention_minutes smallint NOT NULL DEFAULT 10 CHECK (retention_minutes BETWEEN 1 AND 10080),
  bid_timer_seconds smallint NOT NULL DEFAULT 10 CHECK (bid_timer_seconds BETWEEN 5 AND 60),
  group_meetings smallint NOT NULL DEFAULT 1 CHECK (group_meetings IN (1,2)),
  retention_default text NOT NULL DEFAULT 'AUTO_TOP' CHECK (retention_default IN ('AUTO_TOP','NONE')),
  accelerated_round boolean NOT NULL DEFAULT true,
  purse_base integer NOT NULL DEFAULT 12000,
  purse_growth integer NOT NULL DEFAULT 500,
  ruleset jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE league_franchises (
  league_id uuid NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  franchise_id smallint NOT NULL REFERENCES franchises(id),
  owner_user_id uuid REFERENCES users(id),               -- NULL means a bot runs the team
  last_active_at timestamptz,                             -- used for the inactive-creator rule
  PRIMARY KEY (league_id, franchise_id),
  UNIQUE (league_id, owner_user_id)
);
CREATE TABLE seasons (
  id uuid PRIMARY KEY,
  league_id uuid NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  season_no smallint NOT NULL CHECK (season_no >= 1),
  kind text NOT NULL CHECK (kind IN ('MEGA','MINI')),
  status text NOT NULL CHECK (status IN ('SETUP','RETENTION','AUCTION','TRADES','LEAGUE_STAGE','PLAYOFFS','COMPLETE','ARCHIVED')),
  purse integer NOT NULL CHECK (purse > 0),               -- lakhs per team before retentions
  ruleset jsonb NOT NULL DEFAULT '{}',                    -- frozen copy of the rules used, including ratings_version
  retention_deadline timestamptz,
  champion_id smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (league_id, season_no),
  UNIQUE (id, league_id)
);
CREATE TABLE contracts (
  id uuid PRIMARY KEY,
  league_id uuid NOT NULL,
  franchise_id smallint NOT NULL,
  player_id bigint NOT NULL REFERENCES players(id),
  from_season smallint NOT NULL,
  to_season smallint,                                     -- NULL while the player is still with the team
  price integer NOT NULL CHECK (price >= 0),              -- lakhs
  source text NOT NULL CHECK (source IN ('AUCTION','RETAINED','RTM','FILL')),
  CHECK (to_season IS NULL OR to_season >= from_season),
  FOREIGN KEY (league_id, franchise_id) REFERENCES league_franchises (league_id, franchise_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX one_active_contract_per_player ON contracts (league_id, player_id) WHERE to_season IS NULL;
CREATE INDEX contracts_by_team_idx ON contracts (league_id, franchise_id, from_season);

CREATE TABLE season_retentions (
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  franchise_id smallint NOT NULL,
  player_id bigint NOT NULL REFERENCES players(id),
  price integer NOT NULL CHECK (price >= 0),
  PRIMARY KEY (season_id, player_id)
);
CREATE FUNCTION check_retention_cap() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cap int; n int;
BEGIN
  SELECT CASE WHEN s.kind = 'MEGA' THEN 6 ELSE l.mini_max_retentions END INTO cap
    FROM seasons s JOIN leagues l ON l.id = s.league_id WHERE s.id = NEW.season_id;
  SELECT count(*) INTO n FROM season_retentions
    WHERE season_id = NEW.season_id AND franchise_id = NEW.franchise_id;
  IF n > cap THEN RAISE EXCEPTION 'TOO_MANY_RETENTIONS'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER retention_cap AFTER INSERT ON season_retentions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_retention_cap();

CREATE TABLE season_awards (
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  award text NOT NULL CHECK (award IN ('CHAMPION','RUNNER_UP','ORANGE_CAP','PURPLE_CAP','MOST_SIXES','MVP')),
  franchise_id smallint,
  player_id bigint REFERENCES players(id),
  value numeric(8,1),
  PRIMARY KEY (season_id, award)
);
CREATE TABLE season_archives (
  season_id uuid PRIMARY KEY REFERENCES seasons(id) ON DELETE CASCADE,
  object_key text NOT NULL,                               -- compressed ball-by-ball and auction ledger in R2
  engine_version text NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE league_player_season_stats (                 -- the Arena record, one row per player per season
  league_id uuid NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  player_id bigint NOT NULL REFERENCES players(id),
  franchise_id smallint NOT NULL,
  matches smallint NOT NULL DEFAULT 0,
  bat_innings smallint NOT NULL DEFAULT 0, not_outs smallint NOT NULL DEFAULT 0,
  runs integer NOT NULL DEFAULT 0, balls_faced integer NOT NULL DEFAULT 0, highest_score smallint NOT NULL DEFAULT 0,
  fours smallint NOT NULL DEFAULT 0, sixes smallint NOT NULL DEFAULT 0,
  fifties smallint NOT NULL DEFAULT 0, hundreds smallint NOT NULL DEFAULT 0,
  bowl_innings smallint NOT NULL DEFAULT 0, balls_bowled integer NOT NULL DEFAULT 0,
  runs_conceded integer NOT NULL DEFAULT 0, wickets smallint NOT NULL DEFAULT 0,
  best_wickets smallint NOT NULL DEFAULT 0, best_runs smallint NOT NULL DEFAULT 0,
  catches smallint NOT NULL DEFAULT 0, stumpings smallint NOT NULL DEFAULT 0, run_outs smallint NOT NULL DEFAULT 0,
  mvp_points integer NOT NULL DEFAULT 0,
  PRIMARY KEY (season_id, player_id)
);
CREATE TABLE season_groups (
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  franchise_id smallint NOT NULL,
  grp char(1) NOT NULL CHECK (grp IN ('A','B')),            -- Table A or Table B
  PRIMARY KEY (season_id, franchise_id)
);
CREATE TABLE league_player_ratings (
  league_id uuid NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  player_id bigint NOT NULL REFERENCES players(id),
  season_no smallint NOT NULL,                            -- the season these ratings were frozen for
  bat smallint NOT NULL CHECK (bat BETWEEN 0 AND 99),
  bowl smallint NOT NULL CHECK (bowl BETWEEN 0 AND 99),
  vs_pace smallint NOT NULL CHECK (vs_pace BETWEEN 0 AND 99),
  vs_spin smallint NOT NULL CHECK (vs_spin BETWEEN 0 AND 99),   -- the four ratings above are the role starting value plus league adjustment
  adj_bat smallint NOT NULL DEFAULT 0 CHECK (adj_bat BETWEEN -15 AND 15),
  adj_bowl smallint NOT NULL DEFAULT 0 CHECK (adj_bowl BETWEEN -15 AND 15),
  start_version text NOT NULL,                            -- which owner-approved role-defaults file supplied the starting value
  source text NOT NULL CHECK (source IN ('ROLE_DEFAULT','ARENA_UPDATE')),
  PRIMARY KEY (league_id, player_id, season_no)
);
CREATE TABLE chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  league_id uuid NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_recent_idx ON chat_messages (league_id, id DESC);
CREATE TABLE chat_mutes (
  league_id uuid NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted_until timestamptz NOT NULL,
  PRIMARY KEY (league_id, user_id)
);
CREATE TABLE user_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  age_confirmed_at timestamptz NOT NULL,                  -- the user confirmed they are 18 or older
  terms_version text NOT NULL,                            -- which version of the terms they accepted
  terms_accepted_at timestamptz NOT NULL,
  analytics_consent_at timestamptz,                       -- null = no consent
  email_reminders boolean NOT NULL DEFAULT true,
  push_reminders boolean NOT NULL DEFAULT true
);
ALTER TABLE players ADD COLUMN is_reserve boolean NOT NULL DEFAULT false;   -- the owner's reserve list (decision D1): never auctioned, fills short squads
ALTER TABLE players ADD COLUMN hidden boolean NOT NULL DEFAULT false;       -- removed from future pools
ALTER TABLE players ADD COLUMN display_name_override text;                  -- placeholder name set from the admin page
CREATE TABLE scheduled_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league_id uuid NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  note text CHECK (char_length(note) <= 200),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','STARTED','CANCELLED'))
);
CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  keys jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE chat_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id bigint NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  reporter_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (char_length(reason) <= 300),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACTIONED','DISMISSED')),
  handled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_users (user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE user_bans (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL,
  banned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  banned_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE analytics_events (                          -- only for users who gave consent
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pseudo_user text NOT NULL,                              -- keyed hash of the user id, never the id itself
  event text NOT NULL,
  props jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analytics_event_time_idx ON analytics_events (event, created_at);
ALTER TABLE rooms ADD COLUMN season_id uuid UNIQUE REFERENCES seasons(id);
ALTER TABLE tournaments ADD COLUMN season_id uuid UNIQUE REFERENCES seasons(id);
```

The final script was executed on PostgreSQL (PGlite) against stubs of `users`, `franchises`, `players`, `rooms` and `tournaments`. It runs without errors, and these checks passed: a mini season accepts 6 retentions and rejects a 7th; a player cannot have two active contracts; one owner cannot hold two franchises in a league; the league settings reject out-of-range values (two meetings per pair at most, a bid timer between 5 and 60 seconds); empty and over-300-character chat messages are rejected; a rating of 100 and a profile without an age confirmation are rejected; and deleting a league removes its contracts. That last test found a bug (contracts blocked a league from being deleted), which is fixed in the script above. The season kind (mega or mini), the capped and uncapped limits and the rule that each table holds exactly 5 teams are checked in application code (`shared/rules`), not in SQL. **Not built:** deleting a whole league that has an auction and tournament needs a purge job. The Phase 1 bid ledger is append-only (a trigger blocks deletes), so the job must run under a privileged role that can bypass it, and it must delete `rooms` and `tournaments` for the league's seasons first.

**What players can see in History:**

- Every season's final table, champion and awards, with a trophy cabinet per owner.
- Each franchise's squad by season, with purchase and retention prices.
- The auction of each season: who bought whom and at what price.
- Match scorecards and the ball-by-ball for any match.
- Career record for every player inside the league (the Arena record): runs, wickets, sixes, MVP points, and seasons with each team. Real IPL statistics are not shown.
- Head-to-head records between owners.

**Keeping it cheap.** Keep the current season's ball-by-ball rows in PostgreSQL. After a season completes, move them to a compressed archive in R2 and keep only summary tables in the database. Matches can be re-created from seed, lineups and decisions, but only while the engine version is unchanged, so also store the balls and record `engine_version`.

### The four hardest problems and how the design handles them

**1. Simultaneous bids and clock drift.** Each bid is one atomic Valkey script that checks the lot, price, sequence number, purse, squad and overseas limits and applies the bid. Valkey runs scripts one at a time, so arrival order decides. A bid names the sequence number and price the user saw, so a stale click is rejected and returns the new price. A repeated `commandId` returns the first answer. Deadlines are absolute server timestamps stored in Valkey, and workers poll for expiry, so no timer lives in process memory. Clients estimate their clock offset from ping samples and only use it to draw the countdown.

**2. 60 fps 3D next to a React HUD.** Per-frame data never goes through React state. Ball and player positions update inside `useFrame` through refs. Physics runs in a plain TypeScript `MatchRuntime` on a fixed 120 Hz step. The HUD is DOM outside the canvas and reads a snapshot with `useSyncExternalStore`, updated only on discrete events (a ball, a wicket, a phase change). Fast widgets such as the shot-timing meter are moved with `requestAnimationFrame` and a CSS transform, not React state. If the main thread is still over budget on target phones, the runtime can move into a Web Worker.

**3. A 24-match season that never stalls.** Every wait has a deadline and every deadline has a fallback job written in the same database transaction as the state change: lineup deadlines auto-pick the XI, absent humans are covered by AI captains at the next over boundary, long matches finish in Instant mode, and AI-versus-AI fixtures are simulated in the background (about 1.4 ms each in testing) then replayed to spectators on a timer. Live matches are owned through a short Valkey lease, and another node can rebuild a match from its seed plus its decision log.

**4. A live 3D match between two owners, fair despite network lag.** Cricket is turn-based at the level of one delivery, which makes this tractable. The server owns the match and runs the same rules engine as simulated matches. The two owners control the bowler and the batter, set tactics, and the bowling owner places the field before each over. Fielders then move automatically to the ball. Each delivery runs like this:

| # | What happens | Who decides |
|---|---|---|
| 1 | The bowling owner picks line, length, pace and swing or spin on a pitch map (up to 10 seconds). The choice is hidden from the batter. | Bowler, checked by the server |
| 2 | The batting owner may set crease position until the pick is locked. | Batter |
| 3 | The server schedules the release a short time ahead (`releaseAt`, about 600 ms) and sends it to both clients, so both start the bowling animation at the same server time. The ball path reaches the batter about 250 ms before release. | Server |
| 4 | The batter chooses a shot and an aim angle on the 360° radar and presses to time it. The press is stamped with the client's estimate of server time. The window runs from release until contact plus 150 ms. | Batter |
| 5 | The server judges the timing (code below), then combines shot, aim, pitch and ball to get contact quality, direction and distance, and turns that into runs, a wicket or extras. Player ratings change the size of the timing windows and the bowler's accuracy, but humans decide how well each ball goes. | Server |
| 6 | The server sends the result and a compact ball path (about 60 points) so each client animates it, without needing identical floating-point maths on every browser. | Server |

**Field and tactics.** Before each over there is a setup window (30 seconds, a planning value) where the bowling owner picks a field preset or places fielders by hand and chooses the bowling plan, and the batting owner chooses batting intent. The server checks the field against the playing-conditions limits and refuses an illegal one with the reason. Only the field is shown to both sides, so it gives away no hidden information. Fielders then run automatically, and the server uses their positions when it decides whether a shot is stopped, caught or goes for runs. This adds roughly 5 to 10 minutes to a match.

**Fairness under lag.** The client stamps each press with its estimated server time. The server trusts the stamp only within limits: never later than the arrival time, and never earlier than arrival minus a compensation cap (150 ms here). A press that arrives more than 250 ms after contact is dropped: the GOOD window plus the compensation cap, so even at a 300 ms round trip a press inside GOOD still counts (owner decision, 20 December 2026; the first value, 150 ms, dropped honest late-side presses above about 160 ms round trip). In the 3D feasibility test (P6-01, `docs/adr/0054`) simulated honest players through the real server reached the PERFECT window 82.0–82.6% of the time at every round trip from 20 to 300 ms, and a client that lies about its stamp gains at most the cap. The numbers (perfect window 40 ms, good 100 ms, grace 250 ms, cap 150 ms) are planning values to tune in playtests, and I have not measured real Indian network conditions.

```ts
export interface TimingConfig {
  perfectMs: number;          // half-width of the PERFECT window around the contact time
  goodMs: number;             // half-width of the GOOD window
  lateGraceMs: number;        // inputs received after contact time plus this are dropped
  maxCompensationMs: number;  // how far before arrival a client may claim it pressed
}
export type Judgement = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'MISSED';

/**
 * All times are server epoch milliseconds.
 * stampedAt:  the client's estimate of server time when it pressed (from its ServerClock)
 * receivedAt: the server's own clock when the message arrived
 * contactAt:  when the ball reaches the batter, from the scheduled release time plus flight time
 */
export function judgeShot(stampedAt: number, receivedAt: number, contactAt: number, cfg: TimingConfig) {
  if (receivedAt > contactAt + cfg.lateGraceMs) return { judgement: 'MISSED' as Judgement, deltaMs: Infinity };
  // A press cannot happen in the future, and cannot be older than the allowed compensation.
  const trusted = Math.min(receivedAt, Math.max(stampedAt, receivedAt - cfg.maxCompensationMs));
  const deltaMs = trusted - contactAt;                 // negative = early, positive = late
  const a = Math.abs(deltaMs);
  const judgement: Judgement = a <= cfg.perfectMs ? 'PERFECT' : a <= cfg.goodMs ? 'GOOD' : deltaMs < 0 ? 'EARLY' : 'LATE';
  return { judgement, deltaMs };
}
```

This function compiled under `tsc --strict` and passed tests for honest players at several latencies, a delayed packet (dropped), a client stamping 500 ms early (clamped to 150 ms), a client stamping the future (clamped), and the window edges. The rest of the live match (rooms, scheduling, messages) is design only and has not been built or run.

**Disconnects and pauses (planning values).** A missing batter press means the ball is left alone. A missing bowler pick is chosen by the AI. After two missed deliveries in a row, or 30 seconds offline, AI cover plays that side until the owner returns at an over end. A short pause starts at the end of the current over, twice per innings for up to 2 minutes. A longer break uses save and continue: both owners agree, the match is saved at an over end, and it resumes in a later session from the same ball (see "3D pause and resume"). Spectators from the league watch a read-only feed that never shows a hidden pick.

**Cheating.** The client never decides an outcome. Presses faster than a human can react after the ball becomes visible (about 100 ms, a planning value) are rejected and flagged, one press is accepted per delivery, and long streaks of perfect timing are flagged for review.

**How long it takes.** A delivery takes roughly 12 to 20 seconds, so an innings is about 25 to 40 minutes and a full match about 1 to 1.5 hours. Only full matches are offered, because net run rate needs full matches. For a long match the owners can save it and continue in a later session.

### Boundary rules that keep the monolith splittable

1. Each backend module is a package with `domain`, `application`, `infra` and a public `index.ts`. Other modules import only that file (checked in CI).
2. One PostgreSQL schema per module. No cross-module table reads.
3. Domain events are written to an outbox table in the same transaction as the state change.
4. All contracts (Zod schemas, WebSocket events, OpenAPI) live in `shared/contracts`. Every WebSocket message has a version field.
5. One server image runs in three roles: `http`, `ws`, `worker`.
6. Processes are stateless. Sessions, seats and locks live in Valkey and PostgreSQL.
7. Frontend features (`auction-ui`, `tournament-ui`, `game-3d`) export lazy routes. `game-3d` imports none of the others.
8. `rules`, `sim-engine` and `cricket-physics` are pure code with no I/O, so they run on the server, in a worker or in the browser.

---

## 5. Repository structure

pnpm workspaces and Turborepo, with one workspace at the top of the project folder. The code is split into three folders by who uses it: `backend/` (server only), `frontend/` (browser only) and `shared/` (pure packages used by both). The Python project in `data/` sits beside them and is not part of the Node build. Packages are named `@arena/<folder name>`. (Owner decision, 17 December 2026; see `docs/adr/0001`.)

```text
IPL/  (the project folder)
├─ backend/
│  ├─ server/                   # One Fastify app, started with --role=http | ws | worker
│  │  └─ src/
│  │     ├─ main.ts             # role switch, OpenTelemetry, graceful shutdown
│  │     ├─ http/               # REST routes, OpenAPI plugin
│  │     ├─ ws/                 # WebSocket gateway, seat tokens, RESUME
│  │     └─ worker/             # sim-worker, timer poller, pg-boss handlers
│  └─ modules/                  # Backend modules (each is a package with a public index.ts)
│     ├─ identity/              # accounts, sign-in, sessions, seat tokens
│     ├─ league/                # leagues, seasons, contracts, retentions, history, rollover
│     ├─ auction/               # rooms, lots, Valkey scripts, ledger
│     ├─ tournament/            # fixtures, lineups, standings, caps
│     ├─ match-session/         # live match actors, AI cover, live 3D match rooms
│     └─ catalog/               # players, teams, ratings, rulesets, data import
├─ frontend/
│  ├─ web/                      # SPA shell: routes, layout, auth screens (Vite)
│  ├─ auction-ui/               # auction console screens (exports lazy routes)
│  ├─ tournament-ui/            # lineup builder, match center, tournament hub
│  ├─ game-3d/                  # R3F scene, MatchRuntime, camera, animation, asset loaders
│  ├─ ui/                       # design system: tokens, Tailwind preset, Radix wrappers
│  ├─ sdk/                      # API client, WebSocket client, ServerClock
│  └─ sim-lab/                  # developer tool: simulator preview page, built into one HTML file (docs/adr/0009)
├─ shared/
│  ├─ contracts/                # Zod schemas, WebSocket event types, error codes
│  ├─ rules/                    # auction and season rules: increments, maxBid, retentions (pure)
│  ├─ sim-engine/               # ball simulation, AI captains, NRR, fixtures (pure)
│  ├─ cricket-physics/          # deterministic fixed-step ball flight (pure)
│  └─ config/                   # tsconfig bases, boundary rules and the boundary check
├─ data/                        # Python project (uv), separate from pnpm
│  ├─ pyproject.toml
│  ├─ src/arena_data/
│  │  ├─ ingest/                # players.csv, teams.csv and Cricsheet loaders and validators
│  │  ├─ base_rates/            # league-wide base rates per phase from Cricsheet (never per player)
│  │  ├─ ratings/               # owner-approved role starting values, calibration against sim-engine
│  │  └─ export/                # base-rates and role-ratings JSON files with a schema version
│  └─ tests/
├─ assets/                      # Source art (not shipped): Blender files, Mixamo exports
├─ tools/
│  ├─ rules-lab/                # developer tool: pnpm sim, the phase 0 rules lab (docs/adr/0012)
│  └─ load/                     # load and chaos tests: pnpm load (double bid, 1,000 bidders, storm, failover; docs/adr/0028)
├─ infra/
│  ├─ docker/                   # Dockerfile, Caddyfile
│  ├─ compose/                  # single-host stack for stage 1 and local development
│  ├─ tofu/                     # OpenTofu for DigitalOcean and Cloudflare
├─ docs/
│  └─ adr/                      # one short decision record per choice
├─ .github/workflows/
├─ package.json
├─ pnpm-workspace.yaml
└─ turbo.json
```

**Dependency directions (enforced in CI by `pnpm check:boundaries`):**

- `backend` never imports `frontend`, and `frontend` never imports `backend`.
- `backend/server` may import `backend/modules` (public `index.ts` only) and `shared`.
- `backend/modules` import `shared/rules`, `shared/sim-engine`, `shared/contracts` and other modules' public `index.ts` only.
- `frontend` packages may import `shared` and other `frontend` packages. `game-3d` may import `cricket-physics`, `contracts`, `sdk` and `ui`, and nothing else.
- `shared/contracts` may import only Zod.
- `rules`, `sim-engine` and `cricket-physics` import nothing outside the language's standard library.

---

## 6. Getting started

**Prerequisites:** Node.js 26 LTS, pnpm, Docker, Python 3.14 and `uv`.

```bash
# 0. Configure the environment (each setting is explained in .env.example)
cp .env.example .env     # POSTGRES_PASSWORD, DATABASE_URL, VALKEY_URL, AUTH_SECRET; optional: GOOGLE_CLIENT_ID/SECRET, SMTP_URL, ADMIN_EMAILS, VAPID keys, monitoring

# 1. Install dependencies
pnpm install

# 2. Start PostgreSQL and Valkey locally (Docker Desktop); the server and its tests need both.
#    They listen on 55432 and 56379, so a PostgreSQL or Redis you already run is left alone.
docker compose -f infra/compose/dev.yml --env-file .env up -d

# 3. Create the database schema and seed the 2027 player pool
pnpm db:migrate
pnpm db:seed

# 4. Run the web app (http://localhost:5173) and the server with all three roles (HTTP,
#    WebSocket, worker) on http://localhost:3000; API docs at /docs. Sign-in codes print in this
#    terminal until an email provider is set. One role alone: pnpm server --role=http (or ws, worker).
pnpm dev

# 5. Play with friends anywhere through a free temporary link to this computer (docs/share.md):
#    needs cloudflared and a Gmail app password in .env; stop pnpm dev first.
pnpm share

#    Development only, to watch or test a whole auction quickly (the server refuses these in
#    production): DEV_AUCTION_TIMER_MS (bid timer, e.g. 250), DEV_AUCTION_GAP_MS (gap between
#    lots, e.g. 0), DEV_BOT_THINK_MS (bot pause, e.g. 0), DEV_WORKER_TICK_MS (worker tick, e.g. 10).
#    DEV_RTM_TIMER_MS sets each right-to-match step (default: the bid timer), e.g. 3000.
#    DEV_LINEUP_MS, DEV_READY_MS and DEV_CALL_MS shorten the matchday steps.
#    DEV_EMAIL_LOG=<file> also writes sign-in codes to that file, for the browser tests.

# 5. Run all tests and checks
pnpm test
pnpm lint
pnpm check:boundaries

#    Load and chaos tests (P1-15) against a TEST database and Valkey only (they create
#    throwaway accounts): DATABASE_URL=... VALKEY_URL=... pnpm load all

# 6. Browser tests (Playwright, installed Google Chrome). Needs the server with DEV_EMAIL_LOG set
#    (and the fast DEV_ settings above for the complete-auction test) plus the built web app:
pnpm --filter @arena/web build && pnpm --filter @arena/web preview &
#    The admin test also needs the server started with ADMIN_EMAILS=<an address> and E2E_ADMIN_EMAIL=<the same address> here.
DEV_EMAIL_LOG=<same file> pnpm --filter @arena/web exec playwright test
```

**Build the league-wide base rates (Python):**

```bash
cd data
uv sync
uv run python -m arena_data.base_rates.build raw/cricsheet_ipl out/base-rates.json out/role-evidence.json
cd ..
pnpm --filter @arena/catalog import:base-rates data/out/base-rates.json
```

---

## 7. How we will proceed: build plan

> **Superseded for the order of work** by `BUILD_PLAN.md` and `ROADMAP.md`. This section is kept for background only.

Durations assume two full-stack engineers and one part-time artist or technical artist. Steps 1 to 3 already produce a shippable product (multiplayer auction followed by a full simulated season). Step 4 can follow as a separate release.

| Step | Scope | Exit criteria |
|---|---|---|
| **1. Foundations, accounts and league model** (about 3 to 4 weeks) | Create the monorepo and CI with the boundary check. Add `contracts`, `ui` and `sdk`. Create PostgreSQL schemas and migrations, including the league and season tables. Add Better Auth sign-in (Google and email code) with the 18+ confirmation. Build league creation, room codes with passwords, and joining several leagues. Add the installable PWA shell, a minimal admin page (admin allow-list, audit log, player data import with a preview), the terms and privacy pages with recorded acceptance, and the analytics consent switch. Stand up the Python project. Import the data files you supply (the 2027 pool and current squads, with capped status, bowling style and batting hand, and the teams file), compute the league-wide base rates from Cricsheet and load the owner-approved role starting ratings. | You can sign in, create a league and see the player catalog with ratings. CI fails when a module breaks a boundary. |
| **2. Live auction: mega first, then mini** (about 8 to 9 weeks) | Move the `rules` package in, including season, retention and RTM-card rules. Build the Valkey scripts, gateway, rooms, seat tokens, one-live-room-at-a-time lock, reconnection and bots. Build the auction console (10-second timer), the retention screen, the RTM flow, short-squad handling (decision D1), the league chat with moderation, the admin report queue and bans, scheduled sessions with email and web-push reminders, and the usage-events table. Run the first load tests. | 10,000 pairs of bids 20 ms apart produce exactly one winner each. Killing a worker loses no accepted bid. A season 2 mini auction starts from season 1 squads, enforces the retention cap of 5, gives RTM cards for unused slots and deducts retained prices from the purse. Keyboard and screen-reader checks pass. |
| **3. Tournament, season rollover and history** (about 7 to 8 weeks) | Add `sim-engine`. Build handoff, fixtures, lineups, AI cover, deadlines, match sessions, standings, caps, bracket and the tactical match center. Then awards, archiving, the season rollover (contracts, releases, rating updates, next season), the Arena stats panel and the History screens. | A full 24-match season completes with two humans offline, rolls over into season 2, and the season 1 history is still viewable afterwards. Table, net run rate and caps match the engine's own checks. Ratings update within the 5-point cap. |
| **4. Live 3D match center** (about 13 to 16 weeks) | First a vertical slice: one stadium, one pitch, two rigged characters and one delivery with the pitch map, aiming cone and timing meter, built from free assets and played by two people in a test room. Then the server-side match room (scheduling, timing, resolution, ball path messages), full innings with the tactics and field-placement screen, fielders that move automatically to the ball, save and continue across sessions, the spectator view, camera, scoreboard HUD, AI cover for disconnects, loading and quality settings. Playtests with artificial lag of 20 to 300 ms. | Stable 60 fps on the target mid-range phone for a full over. First-load download within budget. A full 20-over match between two people completes, including a forced disconnect. A player at 150 ms round trip hits the perfect window at about the same rate as at 30 ms (within 2 percentage points in automated tests). A match saved at an over end resumes in a later session with the same score, field and lineups, and a spectator sees every ball. |
| **5. Hardening and launch** (about 3 to 4 weeks) | Full load tests, failover drills, accessibility audit, dashboards and alerts, backup and restore drill, privacy and legal review (accounts, 18+ gate, names, data licences), chat moderation check, staged rollout. | Load targets met. Restore drill passed. No open blocker in the accessibility audit. |

Steps 1 to 3 (about 18 to 21 weeks) already produce a shippable product: sign-in, leagues, a multiplayer mega auction, a full simulated season, mini-auction seasons after it, and saved history. Step 4 can follow as a separate release. These durations are my estimates and assume two engineers. The launch date and team size have not been confirmed.

### Working agreements

- **Every decision gets a short ADR** in `docs/adr/` before large work starts.
- **CI must pass before merge:** type check, lint, unit and property tests, the boundary check and a bundle-size budget.
- **Contracts first.** Change `shared/contracts` before the code that uses it.
- **Server-authoritative always.** Clients send intentions (bid, pick bowler, use Impact Player). The server decides and broadcasts.
- **Deterministic shared code.** `rules`, `sim-engine` and `cricket-physics` take a seed, avoid `Math.random`, and, if browsers must ever replay or predict ball paths, avoid transcendental functions (`Math.exp`, `Math.sin`, `Math.pow`) in favour of lookup tables or `+ - * /` and `Math.sqrt`.
- **Small vertical slices.** Finish and demo one working path before widening.

---

## 8. Testing and quality gates

| Area | How |
|---|---|
| Rules and simulation | Property tests: no purse below zero, no squad over 25, no more than 4 overseas players in an XI, no bowler over 4 overs, no consecutive overs by one bowler, no more than 120 legal balls, no more than 10 wickets |
| Determinism | The same seed gives identical output in Instant and paused modes |
| Net run rate and standings | Worked examples, including a successful chase with 9 wickets down (not "all out") and all-out innings counted as 20 overs |
| Seasons and retentions | Season kind follows the cycle (mega, mini, mini, mega). Season 1 allows no retentions. Mega: no retentions, no RTM. Mini: at most 6 retentions, 5 capped and 2 uncapped, at the fixed prices in pick order, and RTM cards equal 6 minus the number retained. Retained prices are deducted from the purse and an over-budget submission is rejected |
| Retention edge cases | A missed deadline applies `retention_default`; picks stay hidden until the window closes; retained players count toward the 25 and 8-overseas limits |
| Joining and live rooms | The room code still works in season 4; a wrong password and an unknown code give the same reply; the 6th failed try in 15 minutes is blocked; a full league refuses a join; one account joins two leagues but cannot be live in two rooms at once; the same account cannot own two franchises in one league; a new password does not remove members; a replaced room code stops working at once |
| Stats panel | Arena career equals the sum of its seasons; average, strike rate and economy show a dash (never NaN or Infinity) when the divisor is zero; Super Overs are excluded; season 1 shows "No Arena matches yet"; every owner sees identical numbers during a lot; the next 3 lots are preloaded; stats update after each match and match the scorecards; a past season's stats never change |
| Ratings update | Ratings change only at the rollover; a league adjustment moves by at most 5 points a season and never beyond ±15 from the starting value; players with too few balls do not change; a newcomer starts from his role's starting value; past seasons keep their ratings; the same results give the same update on every run; the 20-season simulation shows no runaway spread |
| 3D field, pause and spectators | An illegal field (too many outside the circle in the powerplay) is refused with the reason; a legal field changes the fielding outcome in a seeded test; a match saved at an over end resumes with the same score, lineups, field and tactics; a match cannot be saved without the other owner's acceptance; a spectator never receives a hidden pick; someone outside the league cannot join the feed |
| Sessions and reminders | A scheduled session sends the 24-hour and 15-minute emails once each, push only to users who allowed it, nothing to users who switched it off, a cancelled session sends nothing, and no reminder contains the password |
| Admin and bans | A non-admin gets 403 on every admin route; every admin action writes an audit row; a banned account cannot sign in and its franchise goes to a bot; a hidden player leaves future pools and shows a placeholder name; a data import shows a preview and changes nothing until confirmed |
| Analytics | No event is stored without consent; withdrawing consent stops new events; events hold no IP address, chat text or password; events older than 12 months are removed |
| Chat | Length and rate limits hold, a muted user cannot post, a hidden message disappears for everyone, and messages older than 30 days are deleted |
| Short squads | After the accelerated round every squad reaches 18: real unsold players first (within the overseas limit and the purse), then reserve players at ₹30 lakh; a reserve player is never offered in an auction |
| Live 3D matches | The server resolves every ball and clients never decide an outcome; inputs stamped in the future or too early are clamped; late packets are dropped; honest players at 0 to 280 ms round trip are judged alike; a missed press leaves the ball; a forced disconnect hands the side to AI cover; the result enters the table exactly like a simulated one |
| History | Contracts carry across seasons with no player on two teams, past seasons stay unchanged when a new one starts, and archived seasons can be opened |
| Fixtures and playoffs | Many seeds: 5 teams per table, 20 league matches, 4 per team, every pair in a table meets once, 2 home and 2 away per team, at most one match per team per matchday. Playoff seeding: table winners are seeds 1 and 2, runners-up are 3 and 4, and no team from the same table meets in Qualifier 1 or the Eliminator |
| Database | Real PostgreSQL in tests (PGlite or containers), including the overseas trigger |
| Auction under load | `pnpm load` (tools/load, P1-15): 10,000 pairs of bids 0 to 20 ms apart with exactly one winner each; 1,000 simultaneous bidders (100 leagues of 10) with bid replies p95 under 150 ms and p99 under 300 ms; a reconnect storm of all 1,000; a WebSocket server and a worker killed mid-auction. Every run also checks that each connection saw every room event exactly once and that every announced bid is in PostgreSQL |
| End to end | Playwright for flows; real devices for 3D frame rate |
| Accessibility | WCAG 2.2 AA (owner, 20 Dec 2026): `a11y.spec.ts` runs axe-core, a 320 px reflow check and a focus check on every screen; keyboard-only runs, screen-reader live regions, zoom never blocked; the owner's VoiceOver checklist (`docs/accessibility/`) |

---

## 9. Hosting, deployment and cost

**Hosting:** Cloudflare for DNS, CDN, object storage (R2) and basic protection. DigitalOcean Bangalore (BLR1) for servers and managed databases. Hetzner was rejected because of its 2026 price rises and the distance from Singapore. AWS Mumbai is the runner-up.

**Deployment:** one Docker image started in three roles (`http`, `ws`, `worker`). Stage 1 runs on one host with Docker Compose. Stage 2 runs several gateway and worker nodes behind a load balancer with managed PostgreSQL and Valkey. GitHub Actions builds and deploys.

Prices in USD at ₹93 to the dollar, as of December 2026.

| Stage | Setup | Approximate monthly cost |
|---|---|---|
| **Stage 1:** friends beta, 50 to 200 concurrent users | Lean: one 2 vCPU / 4 GB server with PostgreSQL and Valkey in containers, free Cloudflare, free monitoring tiers | **about $30 (₹2,800)** |
| Stage 1, comfortable | Same server plus managed PostgreSQL and Valkey | **about $62 (₹5,800)** |
| **Stage 2:** public season, 5,000+ concurrent users, about 500 rooms | 3 gateway nodes, 2 worker nodes, load balancer, managed PostgreSQL and Valkey with standbys, paid monitoring | **about $566 (₹53,000)**, range roughly $450 to $850 |

Sign-in is required, so budget for a transactional email service for sign-in codes. The Stage 1 totals above do not include a paid email plan, and I have not checked current free-tier limits. History grows with every league and season, so archive finished seasons to R2 as described in section 4.

Stage 2 figures are partly estimates and have not been load-tested. Scale up only for auction nights and match days (the provider bills per second) and back down afterwards.

**Backups (P7-02, `docs/adr/0056`; for the live database on Render, `pnpm live:backup`, `docs/adr/0073`, and every night with `pnpm live:nightly on`, `docs/adr/0074`):** on our own server PostgreSQL gets a full backup every night plus every change archived as it happens (WAL-G), so it can be restored to any moment: at most 5 minutes of play lost, serving again within 1 hour (owner targets). Backups are encrypted with a key only the owner holds, kept 30 days, in a local folder now and in R2 later (a settings change only). Valkey is not backed up: after a loss, a running auction is rebuilt from PostgreSQL when its creator presses Start again, and matchdays carry on by themselves. Setup and the restore runbook: `infra/backup/README.md`; the drill: `pnpm load restore`. With managed PostgreSQL, the provider's own point-in-time backups take this role; the drill should then be run against them.

**Free:** all libraries and tools in the stack. **Paid:** hosting and managed databases, a domain, optional paid monitoring and email plans, and art and animation work if you hire it.

---

## 10. Data, licensing and legal

- **Ball-by-ball history:** Cricsheet. Its data is under two licences for different data, and the match data is commonly described as ODC-By, which requires attribution. Read its licensing page and credit it in the app. It is used only for league-wide base rates per phase, never for a player's rating or statistics.
- **Stats shown while bidding:** only the league's own Arena record is shown, so no real IPL statistics are published. Cricsheet is used only to compute the league-wide base rates. It still needs credit, on a credits page.
- **Bowling style (pace or spin):** taken from `players.csv` for every player in the game. Cricsheet's files do not have it, and because no rating comes from real history, past bowlers' styles are not needed.
- **Kaggle IPL datasets:** each has its own licence. Check each one before use.
- **Player names:** real names are used with an "unofficial" disclaimer (the owner's decision). Real names can still draw objections, so keep names in one data file that can be changed quickly.
- **Team names and colours:** real team names and colours are used with an "unofficial" disclaimer, and the owner has accepted the trademark risk. **Official logos and player photographs are still not used.** Use silhouettes and original crests. If a rights holder objects, the names live in one data file and can be replaced fast.
- **Age:** 18 and over only, confirmed at sign-up. India's data-protection law treats under-18s as children and requires parental consent for them, so the simplest rule is no under-18 accounts. Get legal advice to confirm.
- **Free 3D assets (Mixamo, free stadium models):** record each asset's source and licence in `assets/LICENSES.md`, prefer licences that allow commercial use, and put attribution-required assets on the credits page.
- **Mixamo animations:** free, but the terms limit redistributing the raw assets. Check the current terms.
- **Accounts and personal data:** you will store emails, names, play history, chat messages, push subscriptions and (with consent) usage events. Collect only what you need, publish a privacy policy, let users export and delete their data, and get advice on India's Digital Personal Data Protection Act before launch. The DPDP Rules were notified on 13 November 2025, and the law-firm summaries I read put the notice, consent and children's-data obligations at 13 May 2027, with the consent-manager rules earlier. Confirm the dates with a lawyer, and build to comply from the start.
- **Terms and privacy drafts:** `TERMS_OF_USE_DRAFT.md` and `PRIVACY_POLICY_DRAFT.md` are plain-language starting points with placeholders for the operator name, contact address and grievance contact. They are not legal advice. A lawyer must review them before launch.
- **Analytics and reminders:** each needs a clear notice and a way to switch it off. Analytics is opt-in. Reminders can be switched off per user. Never send marketing in a reminder.
- **Not affiliated** with the BCCI, the IPL or any franchise, and the game uses virtual money only.

### Data files the owner supplies

You said you will provide this data. `players.csv`, `teams.csv` and the Cricsheet files are needed for phase 0 (the rules lab).

| File | Columns | Used for |
|---|---|---|
| `players.csv` | `player_id` (a stable whole number), `player_name`, `country`, `is_overseas` (Y/N), `is_capped` (Y/N), `role` (BAT, WK, AR, PACE, SPIN), `bowling_style` (PACE or SPIN, blank if none), `batting_hand` (L or R), `current_ipl_team` (blank if none), `in_2027_pool` (Y/N), `auction_set` (a positive whole number, filled for every row), `set_code` (such as BA1 or UFA2), `base_price_lakh` (filled for every row, at least 30) | Season 1 pool (the 2027 pool plus every player in current IPL squads), lot order, `is_capped` for mega retention prices, `role` for the starting ratings, pace or spin for the simulator |
| `teams.csv` | `franchise_id` (1 to 10), `team_name`, `short_code`, `primary_colour` and `secondary_colour` (hex, such as #1A2B3C). Generated from the owner's official team list plus `data/input/team_colours.csv` (colours approved by the owner; see `docs/adr/0005`) | The 10 franchises' names and colours, shown with the "unofficial" disclaimer |
| Cricsheet IPL ball-by-ball files | `ipl_male_json.zip` as downloaded from cricsheet.org (1,243 matches, 2008 to 2026, JSON 1.3.0); kept in `data/raw/`, out of git | League-wide base rates per phase only, from the 2023 to 2026 seasons (owner decision; `docs/adr/0007`) |
| `reserve_players.csv` | `player_id` (100001 upward), `player_name`, `country` (India), `is_overseas` (N), `is_capped` (N), `role`, `bowling_style`, `batting_hand`, `domestic_team`, `source`, `base_price_lakh` (30); at least 60 real uncapped Indian domestic players, none in the auction list or a current IPL squad. Full rules: `docs/data/reserve-players.md` | Completing squads still below 18 after the auction (decision D1) |
| ~~`yearly_entrants.csv`~~ | Not used (owner decision, 19 December 2026; `docs/adr/0034`): new players are added by uploading an updated `players.csv` on the admin page | New players for each season's pool |

`players.csv` is **generated** from the official auction list the owner supplies (`data/raw/`, kept out of git); the mapping is in `docs/adr/0003`. Since 18 December 2026 it comes from the updated list (515 entries) through `uv run python -m arena_data.ingest.selected_list`, with the owner's decisions in `docs/adr/0030`. Second listings of the same player are dropped (the first is kept), players missing a batting hand or pace/spin are left out until known, and owner-approved corrections are applied from `data/input/list_corrections.csv`. The result is 463 players in 40 sets, and `docs/data/players-2027-report.md` lists every drop, omission and correction. (The 16 December list gave 295 players; its reader, `arena_data.ingest.auction_list`, is kept.) Dates of birth, caps and other real statistics are never written out.

---

## 11. Risks and open decisions

| Risk or decision | Plan |
|---|---|
| Retentions | **Decided (26 December 2026; `docs/adr/0069`):** none in a mega season; up to 6 in a mini season (5 capped, 2 uncapped at most) at fixed prices. The limit is a league setting (`mini_max_retentions`, 0 to 6, default 6). The official IPL does it the other way round, so do not describe this as the official rule. |
| RTM in mini or mega | **Decided and confirmed:** RTM exists in mini seasons only, and cards = 6 minus the players retained (keep 3, get 3). Mega seasons have no RTM. The official IPL has RTM only at mega auctions. |
| Short league stage | **Decided:** default 4 matches per team (20 in total). The host can choose two meetings per pair (`group_meetings` 2: 8 per team, 40 in total). Points ties are common with 4 matches, so ties fall to wins, net run rate, then a seeded draw. This is a game format, not the official IPL one. **Reviewed 17 December 2026 (P0-10):** in the rules lab, net run rate decided about half of the playoff cut lines; the owner keeps 4 matches as the default. |
| Room code and password | **Decided:** one code per league that never expires and works for every season; joining needs the password; the password is hashed; the creator can change the password or replace the code. |
| Leagues per account | **Decided and confirmed:** several leagues per account (limit 10), but only one live room at a time, with no bot handover. Data from different leagues is never combined. |
| Where IPL stats come from | **Decided:** no real IPL record is shown. Only the Arena record is shown, empty in season 1 and growing from season 2. |
| Stats shown while bidding | **Decided:** Arena record only, sent with `lot.opened`, frozen per season. |
| Real team and player names | **Decided:** real names and colours with an "unofficial" disclaimer; the owner accepts the risk. No official logos or photographs. |
| Age limit | **Decided:** 18 and over, confirmed at sign-up. |
| Sign-in | **Decided:** Google and email code. |
| Money | **Deferred:** free, no ads and virtual money only for now. Decide later. |
| Launch date and team | **Not answered.** You said this is your own project idea. The estimates assume two engineers, so working alone would take longer. Tell me the team size and a target date and I will redo the plan. |
| Hosting | **Deferred.** DigitalOcean Bangalore stays the working default. |
| Licence | **Deferred:** you will decide later, once the app's shape is clearer. Open source or closed is undecided. |
| Project name | **Deferred:** you will decide later. "AUCTION ARENA" is a working name and needs a trademark search before launch. |
| Season 1 pool | **Decided:** the 2027 pool plus every player in the current IPL squads, from your data file. **For now** (18 December 2026) the pool is the 463 players of the updated official 2027 auction list; current-squad players are added when you supply them. Size is likely 500 or more. Every row has an auction set and a base price. |
| Bid timer | **Decided:** 10 seconds by default, reset on every bid, host can change it. |
| Live play | **Decided and confirmed:** live sessions in a room, with pause and resume. Async play over days is not a goal. |
| Short squad after the auction | **Decided (17 December 2026): (A).** Real unsold players are used first; any places still empty are filled from a reserve list of real uncapped Indian domestic players that the owner supplies (`data/input/reserve_players.csv`, format in `docs/data/reserve-players.md`). No players are generated. |
| Real data only | **Decided:** no mock or invented data in the product, the demo or the seed data. Players come from your real `players.csv`, ratings from real ball-by-ball history, and test inputs from real records. |
| 3D results and the table | **Decided:** 3D matches are between two human owners only, played live, and the result counts in the table. **Decided and confirmed:** both owners must agree to play 3D. Full matches only, with pause and resume, so no shorter 3D option. |
| 3D tactics and field | **Decided:** owners can change tactics, and the bowling owner places the field before each over (a 30-second setup window, preset or by hand). Still to write: the full list of field restrictions. |
| Spectators | **Decided:** league members can watch live matches, nobody outside the league. |
| Session reminders | **Decided:** scheduled sessions with email and web-push reminders. SMS is not in v1. You wrote "email or phone": I took phone to mean push notifications on the phone. Tell me if you want SMS, which needs a paid provider. |
| Moderation | **Decided:** admin page for you, and league creators can mute or remove people in their own league. |
| Admin tools | **Decided:** a minimal admin page in v1: data import, report review, bans, quick player-name removal, with an audit log. |
| Terms and privacy | **Decided:** I drafted plain-language versions for a lawyer to review. Still needed: the operator name, contact and grievance contact, and legal review. |
| Usage analytics | **Decided:** yes, first-party and opt-in, with a 12-month limit. A lawyer should confirm opt-in is the right setting. |
| Inactive creator | **Decided and confirmed:** after 14 days, leadership passes to the member who attended the most sessions in the last 30 days. |
| Chat | **Decided:** yes, with moderation (length and rate limits, filter, report, mute). Messages are kept 30 days (my default). |
| Phone support | **Decided:** installable PWA, target a 2022 mid-range Android. iOS PWAs have limits on some features, so test early. |
| Languages | **Decided:** English only at launch. |
| 3D art | **Decided:** free assets (Mixamo, free stadium models). Check each licence. |
| Module 2 name | **Decided:** "IPL-style tournament engine". |
| Mega cycle length | 3 seasons is a game setting (`mega_every`), which matches the gap between the real mega auctions of 2022 and 2025. **Decided (19 December 2026; `docs/adr/0037`):** 2 to 10; the creator can change it and every other league setting at any time on the league page, and a change applies from the next season. |
| Player ratings across seasons | **Decided (17 December 2026):** no rating comes from real IPL history. A rating is the owner-approved starting value for the player's role plus a capped league adjustment, updated after each season from the league's own stats (at most 5 points a season, within ±15 of the starting value). Newcomers start from their role's value. Cricsheet is used only for league-wide base rates. Starting values approved 17 December 2026 (`docs/adr/0010`). **Decided 19 December 2026** after the 20-season simulation (`docs/adr/0052`): players are compared within their role, 20% of the adjustment is given back each season, K and the limits are unchanged. **Open:** whether to split the update by pace and spin, or by phase. |
| Purse growth | **Decided:** ₹120 Cr plus ₹5 Cr per season, no reset at mega seasons, no carry-over of unspent money. Both numbers are league settings. |
| New players each season | **Decided:** yearly import job with `is_capped` and `is_active` flags. New entrants come from the admin players import (owner decision, 19 December 2026; `docs/adr/0034`). |
| History size | Archive finished seasons to R2 and keep summaries in PostgreSQL. |
| TypeScript 7 tooling support | Check Biome, Vite plugins and type-aware lint early. Fall back to 6.0. |
| Cross-browser determinism | No longer needed for live 3D, because the server sends the ball path. It matters only if browsers must replay or predict ball paths. Then remove transcendental functions from the shared packages. |
| 3D art and animation | The largest schedule risk. Budget for a technical artist and start the vertical slice early. |
| Mobile performance | Frame budget is a target. Test on real mid-range Android phones at the start of Step 4. |
| WebGPU | Stay on WebGL 2 for launch. Revisit when WebGPU is no longer experimental in three.js and supported by target browsers. |
| Live head-to-head 3D matches | **Decided: in scope, human against human only, the server decides every ball.** This is now the riskiest part of the build: fairness under network lag, matches that last about an hour, disconnects and cheating. Playtest early with artificial lag. Colyseus is no longer the first thing to evaluate, because the existing `ws` protocol can carry a few small messages per delivery. Revisit if playtests show problems. |
| PostgreSQL 19 | Released November 2026. Adopt after its first minor releases and managed-provider support. |
| Redis versus Valkey | Valkey chosen for its BSD licence. Redis 8 works technically but carries AGPL, RSAL or SSPL terms. |
| Unverified choices | Better Auth and `iovalkey` versions, and Stage 2 cost line items marked as estimates in the stack document. |

---

## 12. Contributing

1. Read `docs/blueprints/` and the relevant ADRs.
2. Open an issue describing the change, with the module it belongs to.
3. Branch from `main`, keep pull requests small, and make sure `pnpm test`, `pnpm lint` and `pnpm check:boundaries` pass.
4. Never add logos, photographs or data without a documented licence.

**Licence:** to be decided before the first public commit. Until then, all rights reserved.
