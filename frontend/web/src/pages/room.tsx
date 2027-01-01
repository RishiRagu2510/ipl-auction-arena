// The live room (P1-11, P1-12, P1-13): enter with a seat token, see the auction live, bid with one
// press (or B), chat with the league, and come back after a drop without missing anything (RESUME).
import type { ErrorCode, ServerEvent, SquadsResponse } from '@arena/contracts';
import { RoomConnection, type RoomStatus } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAfterAuction } from '../auction/after';
import { Commentator, commentaryOn, setCommentaryOn, speak } from '../auction/commentary';
import { fillNotice } from '../auction/fill-notice';
import { bidOption, LotPanel, type Team } from '../auction/panel';
import { PlayersList } from '../auction/players-list';
import { bidCue, setSoundOn, soundOn, sounds } from '../auction/sound';
import { SquadBoards } from '../auction/squads';
import { type AuctionView, apply, setName } from '../auction/state';
import { CHAT_REFUSALS, type ChatFeed, ChatPanel } from '../chat/panel';
import { Reactions } from '../chat/reactions';
import { api, formatLakh, PHASE_WORDS } from '../client';
import { useFranchises, useMe } from '../queries';
import { AwardsCard } from '../season/awards';
import { MatchesCard } from '../season/matches';
import { PredictionsCard } from '../season/predictions';
import { QuickCard } from '../season/quick';
import { ResultsCard } from '../season/results';
import { SeasonCard } from '../season/rollover';
import { type RoomSection, sectionTabs } from '../season/sections';
import { SquadReportCard } from '../season/squad-report-card';
import { TeamOfSeason } from '../season/story-view';
import { TableCard } from '../season/table';
import { Section, SectionTabs } from '../season/tabs';
import { TradesCard } from '../season/trades';
import { Loading, Title } from '../shell';
import { SeasonTimed } from '../timed/season-timed';

const STATUS_WORDS: Record<RoomStatus['kind'], string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Connection lost. Reconnecting…',
  moved: 'You are live in another tab or on another device now.',
  elsewhere: 'You are live in another room.',
  closed: 'Disconnected.',
};

/** Why a bid was refused, in plain words. */
const REFUSED: Partial<Record<ErrorCode, string>> = {
  STALE_BID: 'Someone bid first.',
  NOT_NEXT_INCREMENT: 'The price moved on.',
  ALREADY_HIGHEST_BIDDER: 'You already have the highest bid.',
  LOT_CLOSED: 'Too late: this player is closed.',
  AUCTION_PAUSED: 'The auction is paused.',
  ABOVE_MAX_BID: 'That is above your maximum bid.',
  PURSE_EXCEEDED: 'That is more than your purse.',
  SQUAD_FULL: 'Your squad is full.',
  OVERSEAS_LIMIT: 'You already have 8 overseas players.',
  FORBIDDEN: 'You take over this franchise from the next player.',
};

export function RoomPage() {
  const { leagueId = '' } = useParams();
  const qc = useQueryClient();
  const league = useQuery({ queryKey: ['league', leagueId], queryFn: () => api.league(leagueId) });
  const squads = useQuery({ queryKey: ['squads', leagueId], queryFn: () => api.squads(leagueId) });
  // The players list (upcoming, sold, unsold): refreshed as lots open and close.
  const auctionPlayers = useQuery({
    queryKey: ['auction-players', leagueId],
    queryFn: () => api.auctionPlayers(leagueId),
  });
  const teams = useFranchises();
  const me = useMe();
  const [status, setStatus] = useState<RoomStatus>({ kind: 'connecting' });
  const [current, setView] = useState<AuctionView | null>(null);
  // The finished auction stays on show for a while (docs/adr/0082).
  const { view, opensAt, leave } = useAfterAuction(leagueId, current);
  const [feed, setFeed] = useState<{ id: number; text: string }[]>([]);
  const [announce, setAnnounce] = useState('');
  /** My match in 3D, over the page; it stays when the matchday goes on. */
  const [threeD, setThreeD] = useState<{ seasonId: string; matchNo: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sound, setSound] = useState(soundOn);
  // Outside the auction the room is in tabs (docs/adr/0076), with a dot where something is new.
  const [section, setSection] = useState<RoomSection>('MAIN');
  const [news, setNews] = useState<ReadonlySet<RoomSection>>(new Set());
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const [mobileTab, setMobileTab] = useState<'SQUADS' | 'PLAYERS' | 'CHAT' | 'FEED'>('SQUADS');
  // The commentator (owner decisions, 20 December 2026): off by default; text and the browser's voice.
  const [commentary, setCommentary] = useState(commentaryOn);
  const [commentaryLine, setCommentaryLine] = useState<string | null>(null);
  const commentaryRef = useRef(commentary);
  commentaryRef.current = commentary;
  const conn = useRef<RoomConnection | null>(null);
  const viewRef = useRef<AuctionView | null>(null);
  const lineId = useRef(0);
  // Room events also go to the chat panel.
  const chatListeners = useRef(new Set<(e: ServerEvent) => void>());
  const chatFeed = useRef<ChatFeed>({
    listen: (fn) => {
      chatListeners.current.add(fn);
      return () => chatListeners.current.delete(fn);
    },
  }).current;
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const myFranchiseRef = useRef<number | null>(null);

  const teamName = useCallback(
    (id: number) => teams.data?.find((t) => t.franchiseId === id)?.shortCode ?? `Franchise ${id}`,
    [teams.data],
  );
  const teamNameRef = useRef(teamName);
  teamNameRef.current = teamName;
  const commentatorRef = useRef<Commentator | null>(null);

  useEffect(() => {
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    // After the ledger has written the lot (a moment after the event), read the list again.
    const refreshPlayers = () =>
      setTimeout(() => void qc.invalidateQueries({ queryKey: ['auction-players', leagueId] }), 400);
    const mark = (id: RoomSection) => {
      if (sectionRef.current !== id) setNews((n) => new Set(n).add(id));
    };
    const say = (text: string, toFeed = true) => {
      setAnnounce(text);
      if (toFeed) setFeed((f) => [{ id: ++lineId.current, text }, ...f].slice(0, 14));
    };
    const apiOrigin = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '');
    const wsUrl = apiOrigin
      ? `${apiOrigin.replace(/^http/, 'ws')}/ws`
      : `${scheme}://${window.location.host}/ws`;
    const c = new RoomConnection({
      url: wsUrl,
      pingMs: 15_000,
      seat: async () => (await api.seat(leagueId)).seatToken,
      onStatus: setStatus,
      onEvent: (e: ServerEvent) => {
        for (const fn of chatListeners.current) fn(e);
        if (e.type === 'chat.message') mark('CHAT');
        // The view before this event (the sold player's details come from the lot on show).
        const before = viewRef.current;
        const after =
          e.type === 'room.state'
            ? apply(before ?? ({} as AuctionView), e)
            : before
              ? apply(before, e)
              : before;
        viewRef.current = after;
        setView(after);
        const name = teamNameRef.current;
        // The commentator follows every event, so it knows the lot even while switched off.
        commentatorRef.current ??= new Commentator((id) => teamNameRef.current(id));
        const line = commentatorRef.current.on(e, before, after);
        if (line && commentaryRef.current) {
          setCommentaryLine(line.text);
          speak(line);
        }
        switch (e.type) {
          case 'room.state':
            say('You entered the room.');
            break;
          case 'lot.opened':
            refreshPlayers();
            refreshPlayers();
            say(
              `Now: ${e.payload.player.name}, base ${formatLakh(e.payload.player.basePrice)}. Set ${e.payload.player.auctionSet}, ${setName(e.payload.player.setCode)}.`,
            );
            break;
          case 'bid.placed':
            say(`${name(e.payload.franchiseId)} bids ${formatLakh(e.payload.amount)}.`);
            if (soundRef.current)
              sounds[
                bidCue(
                  before?.lot?.current?.franchiseId ?? null,
                  e.payload.franchiseId,
                  myFranchiseRef.current,
                )
              ]();
            break;
          case 'rtm.offered':
            say(
              `${name(e.payload.franchiseId)} has a right to match: ${formatLakh(e.payload.price)} or more.`,
            );
            break;
          case 'rtm.claimed':
            say(
              `Right to match at ${formatLakh(e.payload.amount)}. The winning bidder may pay more, once.`,
            );
            break;
          case 'rtm.raised':
            say(`${name(e.payload.franchiseId)} pays ${formatLakh(e.payload.amount)} to keep him.`);
            break;
          case 'rtm.decided':
            say(e.payload.used ? 'Right to match used.' : 'No right to match.', false);
            break;
          case 'lot.going':
            say(e.payload.stage === 'ONCE' ? 'Going once.' : 'Going twice.', false);
            if (soundRef.current) sounds.going();
            break;
          case 'lot.sold':
            refreshPlayers();
            say(
              `Sold to ${name(e.payload.franchiseId)} for ${formatLakh(e.payload.price)}${e.payload.source === 'RTM' ? ' by right to match' : ''}.`,
            );
            if (soundRef.current) sounds.sold();
            if (before?.lot?.lotId === e.payload.lotId) {
              const p = before.lot.player;
              const sold = {
                playerId: p.playerId,
                name: p.name,
                role: p.role,
                isOverseas: p.isOverseas,
                price: e.payload.price,
                source: e.payload.source,
              };
              qc.setQueryData<SquadsResponse>(['squads', leagueId], (o) =>
                o
                  ? {
                      ...o,
                      franchises: o.franchises.map((f) =>
                        f.franchiseId === e.payload.franchiseId &&
                        !f.players.some((x) => x.playerId === p.playerId)
                          ? { ...f, players: [...f.players, sold] }
                          : f,
                      ),
                    }
                  : o,
              );
            }
            break;
          case 'lot.unsold':
            refreshPlayers();
            say('Unsold.');
            break;
          case 'auction.paused':
            say('The auction is paused.');
            break;
          case 'auction.resumed':
            say('The auction goes on.');
            break;
          case 'auction.accelerated':
            refreshPlayers();
            say(`Accelerated round: ${e.payload.lots} unsold players come up once more.`);
            break;
          case 'auction.skipped':
            refreshPlayers();
            say(
              e.payload.mode === 'set'
                ? `Set skipped: ${e.payload.lots} ${e.payload.lots === 1 ? 'player goes' : 'players go'} unsold for now.`
                : `Skipping to the tournament: ${e.payload.lots} ${e.payload.lots === 1 ? 'player goes' : 'players go'} unsold.`,
            );
            break;
          case 'auction.finished':
            say('The auction is over.');
            break;
          case 'auction.filled':
            say(fillNotice(e.payload.fills.length, e.payload.short, teamNameRef.current));
            void qc.invalidateQueries({ queryKey: ['squads', leagueId] });
            break;
          case 'season.phase':
            say(`The season moved to: ${PHASE_WORDS[e.payload.phase] ?? e.payload.phase}.`);
            refreshPlayers();
            void qc.invalidateQueries({ queryKey: ['table'] });
            void qc.invalidateQueries({ queryKey: ['squads', leagueId] });
            void qc.invalidateQueries({ queryKey: ['league', leagueId] });
            break;
          case 'timed.update':
            void qc.invalidateQueries({
              predicate: (q) => q.queryKey[0] === 'timed' && q.queryKey[2] === e.payload.matchNo,
            });
            if (e.payload.status === 'DONE') void qc.invalidateQueries({ queryKey: ['matches'] });
            break;
          case 'trades.opened':
          case 'hand.update':
            if (e.type === 'hand.update') {
              void qc.invalidateQueries({
                predicate: (q) => q.queryKey[0] === 'hand' && q.queryKey[2] === e.payload.matchNo,
              });
              if (e.payload.status === 'DONE') void qc.invalidateQueries({ queryKey: ['matches'] });
              break;
            }
            say('The trade window is open: swap players with other owners before the season.');
            void qc.invalidateQueries({ queryKey: ['trades'] });
            break;
          case 'quick.update':
            void qc.invalidateQueries({ queryKey: ['quick', leagueId] });
            void qc.invalidateQueries({ queryKey: ['quick-hand', leagueId] });
            if (e.payload.status === 'INVITED' && e.payload.guest === myFranchiseRef.current) {
              say(`${name(e.payload.host)} asks you for a quick match.`);
              mark('QUICK');
            }
            break;
          case 'trade.offered':
            if (e.payload.to === myFranchiseRef.current) {
              say(`${name(e.payload.from)} sent you a trade offer.`);
              mark('MAIN');
            }
            void qc.invalidateQueries({ queryKey: ['trades'] });
            break;
          case 'trade.updated':
            void qc.invalidateQueries({ queryKey: ['trades'] });
            break;
          case 'trade.done':
            say(`${name(e.payload.from)} and ${name(e.payload.to)} made a trade.`);
            void qc.invalidateQueries({ queryKey: ['trades'] });
            void qc.invalidateQueries({ queryKey: ['squads', leagueId] });
            break;
          case 'retention.opened':
            say(
              e.payload.maxRetentions
                ? `Retention is open: keep up to ${e.payload.maxRetentions} players.`
                : 'A mega season: nobody is retained, and every player goes into the auction.',
            );
            void qc.invalidateQueries({ queryKey: ['league', leagueId] });
            void qc.invalidateQueries({ queryKey: ['retention'] });
            break;
          case 'retention.submitted':
            say(
              `${e.payload.count} ${e.payload.count === 1 ? 'owner has' : 'owners have'} submitted retentions.`,
              false,
            );
            void qc.invalidateQueries({ queryKey: ['retention'] });
            break;
          case 'retention.closed':
            say('Retention has closed.');
            break;
          case 'retention.revealed':
            say("Everyone's retentions are revealed.");
            void qc.invalidateQueries({ queryKey: ['retention'] });
            break;
          case 'matches.step':
            if (e.payload.status === 'DONE') say('The league stage is complete.');
            else if (e.payload.status === 'PAUSED') say('The matches are paused.');
            else if (e.payload.step === 'LINEUPS')
              say(`Matchday ${e.payload.matchday}: set your lineup.`);
            else say(`Matchday ${e.payload.matchday}: ready check.`);
            if (e.payload.status === 'RUNNING') mark('MAIN');
            void qc.invalidateQueries({ queryKey: ['matches'] });
            break;
          case 'live.window':
            void qc.invalidateQueries({ queryKey: ['live'] });
            if (e.payload.innings === null) void qc.invalidateQueries({ queryKey: ['matches'] });
            break;
          case 'matches.progress':
            void qc.invalidateQueries({ queryKey: ['matches'] });
            break;
          case 'matches.played':
            say(`Matchday ${e.payload.matchday} has been played.`);
            mark('RESULTS');
            void qc.invalidateQueries({ queryKey: ['matches'] });
            void qc.invalidateQueries({ queryKey: ['table'] });
            break;
          case 'season.held':
            say('A squad cannot field a team of 11 yet, so the season waits.');
            break;
          case 'bid.rejected': {
            if (e.payload.code === 'AUCTION_PAUSED') {
              setView((v) => (v ? { ...v, paused: true } : v));
            }
            const amount = e.payload.current.amount;
            setProblem(
              `${REFUSED[e.payload.code] ?? 'Bid refused.'}${amount ? ` Now ${formatLakh(amount)}.` : ''}`,
            );
            break;
          }
          case 'error':
            // Chat refusals show in the chat; others above the room.
            if (e.payload.code !== 'ALREADY_LIVE_ELSEWHERE' && !CHAT_REFUSALS[e.payload.code])
              setProblem(e.payload.message);
            break;
          default:
        }
      },
    });
    conn.current = c;
    c.connect();
    return () => c.close();
  }, [leagueId, qc]);

  const myFranchise = league.data?.franchises.find((f) => f.isYou)?.franchiseId ?? null;
  myFranchiseRef.current = myFranchise;
  const live = status.kind === 'live';
  const bid = useCallback(
    (amount: number) => {
      const lot = view?.lot;
      if (!lot || !conn.current) return;
      setProblem(null);
      conn.current.send('bid', { lotId: lot.lotId, amount, seenSeq: lot.priceSeq });
    },
    [view?.lot],
  );

  // B bids the amount on the button, from anywhere on the page (not while typing in a field).
  const bidRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'b' && e.key !== 'B') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))
        return;
      e.preventDefault();
      bidRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  bidRef.current = () => {
    const button = document.querySelector<HTMLButtonElement>('[data-testid="bid-button"]');
    if (button && !button.disabled) button.click();
  };

  const tabs = sectionTabs(view?.phase, Boolean(view?.lot));
  const mainTab = tabs[0]?.label;
  // A new part of the season (trades, matches, awards) opens by itself.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the first tab changes
  useEffect(() => {
    setSection('MAIN');
    setNews(new Set());
  }, [mainTab]);
  const open = (id: RoomSection) => {
    setSection(id);
    setNews((n) => new Set([...n].filter((x) => x !== id)));
    window.scrollTo(0, 0);
  };

  if (league.isPending) return <Loading />;
  const l = league.data;
  const teamList: Team[] = teams.data ?? [];
  const playing = ['LEAGUE_STAGE', 'PLAYOFFS', 'COMPLETE'].includes(view?.phase ?? '');
  // A phone shows one section at a time during the auction only; otherwise chat and feed are there.
  const tabbed = view?.phase === 'AUCTION' || Boolean(view?.lot);
  const owners = new Map(
    (l?.franchises ?? [])
      .filter((f) => f.owner !== null)
      .map((f) => [f.franchiseId, f.owner?.displayName ?? '']),
  );
  const msUntil = (d: number) => conn.current?.clock.msUntil(d) ?? Math.max(0, d - Date.now());

  return (
    <div className="flex flex-col gap-6 pb-24 lg:pb-0">
      <Title
        compact
        sub={
          l
            ? `Season ${view?.seasonNo ?? l.seasonNo} · ${PHASE_WORDS[view?.phase ?? l.phase] ?? l.phase}`
            : undefined
        }
      >
        {l?.name ?? 'Room'}
      </Title>
      <p className="sr-only" aria-live="assertive" aria-atomic="true" data-testid="announcer">
        {announce}
      </p>
      <div
        // Stays in view, except on a phone during the auction: the bid bar has the room there.
        className={`${view?.lot ? 'lg:sticky' : 'sticky'} top-0 z-30 -mx-2 flex flex-col gap-1 rounded-b-xl bg-night-950/90 px-2 py-1 backdrop-blur`}
      >
        <div className="flex items-center gap-3">
          <span
            className={`size-3 rounded-full ${live ? 'bg-good' : status.kind === 'reconnecting' || status.kind === 'connecting' ? 'bg-gold-400' : 'bg-bad'}`}
            aria-hidden="true"
          />
          <span data-testid="room-status" role="status">
            {STATUS_WORDS[status.kind]}
          </span>
          <div className="ml-auto">
            <Reactions
              feed={chatFeed}
              live={live}
              ageOf={(at) => (conn.current?.clock.serverNow() ?? Date.now()) - at}
              teamName={teamName}
              onReact={(reaction) => conn.current?.send('react', { reaction })}
            />
          </div>
        </div>
        {tabs.length ? (
          <SectionTabs tabs={tabs} active={section} news={news} onOpen={open} />
        ) : null}
      </div>
      {status.kind === 'elsewhere' ? (
        <Alert tone="error">
          <p>
            You are already live in "{status.name}", in another tab or on another device. You can be
            live in one room at a time.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button onClick={() => conn.current?.enterHere()}>Enter here instead</Button>
            <Link className="underline" to={`/league/${status.leagueId}/room`}>
              Go to "{status.name}"
            </Link>
          </div>
        </Alert>
      ) : null}
      {status.kind === 'moved' ? (
        <div>
          <Button onClick={() => conn.current?.enterHere()}>Continue here</Button>
        </div>
      ) : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {view ? (
        <div
          className={`flex flex-col gap-6 ${
            view.phase === 'AUCTION' || view.lot
              ? 'lg:grid lg:grid-cols-[3fr_2fr] lg:grid-rows-[auto_1fr] lg:items-start'
              : ''
          }`}
        >
          <div className="order-1 flex flex-col gap-6 lg:order-none lg:col-start-1">
            {view.phase === 'AUCTION' || view.lot ? (
              <LotPanel
                leagueId={leagueId}
                view={view}
                // The whole squad, players kept from last season too.
                mine={squads.data?.franchises
                  .find((f) => f.franchiseId === myFranchise)
                  ?.players.map((p) => p.role)}
                teams={teamList}
                myFranchise={myFranchise}
                live={live}
                msUntil={msUntil}
                onBid={bid}
                isCreator={Boolean(l?.isCreator)}
                onPause={() => conn.current?.send('auction.pause', {})}
                onResume={() => conn.current?.send('auction.resume', {})}
                onSkipPlayer={() => conn.current?.send('auction.skip_player', {})}
                onSkipSet={() => conn.current?.send('auction.skip_set', {})}
                onSkipToTournament={() => conn.current?.send('auction.skip_to_tournament', {})}
                opensAt={opensAt}
                onContinue={async () => {
                  leave();
                  return opensAt !== null || (await api.finishAuction(leagueId)).ready;
                }}
                sound={sound}
                onRtmDecide={(amount) => {
                  const lot = view.lot;
                  if (!lot || !conn.current) return;
                  setProblem(null);
                  conn.current.send('rtm.decide', {
                    lotId: lot.lotId,
                    use: amount !== null,
                    ...(amount === null ? {} : { amount }),
                  });
                }}
                onRtmRaise={(amount) => {
                  const lot = view.lot;
                  if (!lot || !conn.current) return;
                  setProblem(null);
                  conn.current.send('rtm.raise', { lotId: lot.lotId, amount });
                }}
                onSound={(on) => {
                  setSound(on);
                  setSoundOn(on);
                }}
                commentary={commentary}
                commentaryLine={commentaryLine}
                onCommentary={(on) => {
                  setCommentary(on);
                  setCommentaryOn(on);
                  if (!on) setCommentaryLine(null);
                }}
              />
            ) : l?.isCreator && view.phase === 'SETUP' ? (
              <Card>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-lg font-bold">Ready?</h2>
                  <span className="rounded-full bg-night-800 px-3 py-1 text-xs font-medium text-ink-muted ring-1 ring-night-700">
                    {l.franchises.filter((f) => f.owner).length}/{l.franchises.length} owners joined
                  </span>
                </div>
                <p className="mb-3 text-sm text-ink-muted">
                  Start season {view.seasonNo}'s mega auction. Bots bid for every franchise without
                  an owner.
                  <span className="max-lg:hidden"> During the auction, press B to bid.</span>
                </p>
                <Button
                  data-guide="start-auction"
                  disabled={!live}
                  onClick={() => conn.current?.send('auction.start', {})}
                >
                  Start the auction
                </Button>
              </Card>
            ) : view.phase === 'SETUP' ? (
              <Card>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-ink-muted">Waiting for the creator to start the auction.</p>
                  {l ? (
                    <span className="rounded-full bg-night-800 px-3 py-1 text-xs font-medium text-ink-muted ring-1 ring-night-700">
                      {l.franchises.filter((f) => f.owner).length}/{l.franchises.length} owners
                      joined
                    </span>
                  ) : null}
                </div>
              </Card>
            ) : null}
            <Section id="MAIN" tabbed={tabs.length > 0} active={section}>
              {view.phase === 'ARCHIVED' && l?.seasonId ? (
                <AwardsCard seasonId={l.seasonId} />
              ) : null}
              {playing && l?.seasonId ? (
                <MatchesCard
                  seasonId={l.seasonId}
                  seasonNo={view.seasonNo}
                  isCreator={Boolean(l?.isCreator)}
                  live={live}
                  onOpen3d={(matchNo) => l.seasonId && setThreeD({ seasonId: l.seasonId, matchNo })}
                />
              ) : null}
              {view.phase === 'TRADES' && l?.seasonId ? (
                <div className="flex flex-col gap-6">
                  <TradesCard
                    seasonId={l.seasonId}
                    seasonNo={view.seasonNo}
                    isCreator={Boolean(l?.isCreator)}
                    live={live}
                    teams={teamList}
                  />
                  {myFranchise !== null ? (
                    <SquadReportCard
                      franchises={squads.data?.franchises ?? []}
                      mine={myFranchise}
                      basePrice={
                        new Map(
                          (auctionPlayers.data?.players ?? []).map((p) => [
                            p.player.playerId,
                            p.player.basePrice,
                          ]),
                        )
                      }
                    />
                  ) : null}
                </div>
              ) : null}
              <SeasonCard
                leagueId={leagueId}
                seasonId={l?.seasonId ?? null}
                seasonNo={view.seasonNo}
                phase={view.phase}
                isCreator={Boolean(l?.isCreator)}
                live={live}
                settings={l?.settings}
                squads={squads.data?.franchises}
                myFranchise={myFranchise}
                onStartAuction={() => {
                  setProblem(null);
                  conn.current?.send('auction.start', {});
                }}
              />
            </Section>
            {view.phase === 'ARCHIVED' && l?.seasonId ? (
              <Section id="BEST" tabbed active={section}>
                <TeamOfSeason seasonId={l.seasonId} />
              </Section>
            ) : null}
            {playing && l?.seasonId ? (
              <Section id="RESULTS" tabbed active={section}>
                <ResultsCard
                  seasonId={l.seasonId}
                  seasonNo={view.seasonNo}
                  myFranchise={myFranchise}
                  isBot={(id) => view.franchises.find((f) => f.franchiseId === id)?.isBot ?? true}
                />
              </Section>
            ) : null}
            {(playing || view.phase === 'ARCHIVED') && l?.seasonId ? (
              <>
                <Section id="PREDICT" tabbed active={section}>
                  <PredictionsCard seasonId={l.seasonId} live={live} />
                </Section>
                <Section id="TABLE" tabbed active={section}>
                  <TableCard seasonId={l.seasonId} part="TABLE" />
                </Section>
                <Section id="STATS" tabbed active={section}>
                  <TableCard seasonId={l.seasonId} part="STATS" />
                </Section>
              </>
            ) : null}
            {tabs.length ? (
              <Section id="QUICK" tabbed active={section}>
                <QuickCard
                  leagueId={leagueId}
                  myFranchise={myFranchise}
                  teams={teamList}
                  owners={owners}
                  live={live}
                />
              </Section>
            ) : null}
          </div>
          {view.phase === 'AUCTION' || view.lot ? (
            <div
              className="order-2 grid grid-cols-4 gap-1 rounded-xl bg-night-900 p-1 ring-1 ring-night-700 lg:hidden"
              role="tablist"
              aria-label="Room sections"
            >
              {(
                [
                  ['SQUADS', 'Squads'],
                  ['PLAYERS', 'Players'],
                  ['CHAT', 'Chat'],
                  ['FEED', 'Feed'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === id}
                  onClick={() => setMobileTab(id)}
                  className={`rounded-lg px-2 py-2 text-center text-xs font-semibold transition ${
                    mobileTab === id
                      ? 'bg-gold-400 text-night-950'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <div
            {...(tabs.length
              ? { role: 'tabpanel', id: 'panel-CHAT', 'aria-labelledby': 'tab-CHAT' }
              : {})}
            className={`order-3 flex-col gap-3 lg:order-none lg:col-start-1 ${tabs.length && section !== 'CHAT' ? 'hidden' : 'flex'}`}
          >
            <div className={!tabbed || mobileTab === 'CHAT' ? 'block' : 'hidden lg:block'}>
              <ChatPanel
                leagueId={leagueId}
                myUserId={me.data?.userId ?? null}
                isCreator={Boolean(l?.isCreator)}
                teams={teamList}
                live={live}
                feed={chatFeed}
                onSend={(body) => conn.current?.send('chat.send', { body })}
              />
            </div>
            <div className={!tabbed || mobileTab === 'FEED' ? 'block' : 'hidden lg:block'}>
              <Card>
                <h2 className="mb-3 text-lg font-bold">What is happening</h2>
                {feed.length ? (
                  // Scrolls: focusable, so keyboard users can scroll it too (WCAG 2.1.1).
                  <section
                    className="max-h-60 overflow-y-auto overflow-x-auto rounded-lg pr-1 focus-visible:outline-2 focus-visible:outline-gold-400"
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus
                    tabIndex={0}
                    aria-label="Latest updates"
                  >
                    <ol className="flex flex-col gap-1 text-sm" data-testid="room-feed">
                      {feed.map((line, idx) => {
                        const kind = line.text.includes('sold to')
                          ? { label: 'Sold', cls: 'bg-good/15 text-good' }
                          : line.text.includes('unsold')
                            ? { label: 'Unsold', cls: 'bg-night-700 text-ink-muted' }
                            : line.text.startsWith('Now:')
                              ? { label: 'Lot', cls: 'bg-gold-400/15 text-gold-300' }
                              : line.text.includes('bids')
                                ? { label: 'Bid', cls: 'bg-sky-500/15 text-sky-300' }
                                : { label: 'Info', cls: 'bg-night-800 text-ink-muted' };
                        return (
                          <li
                            key={line.id}
                            className={`flex items-baseline gap-3 rounded-lg px-2 py-1.5 ${idx === 0 ? 'bg-night-800 font-semibold text-ink' : 'text-ink-muted'}`}
                          >
                            <span
                              className={`w-14 shrink-0 rounded py-0.5 text-center text-[10px] font-semibold ${kind.cls}`}
                            >
                              {kind.label}
                            </span>
                            <span className="min-w-0">{line.text}</span>
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                ) : (
                  <p className="text-sm text-ink-faint">Nothing yet.</p>
                )}
              </Card>
            </div>
          </div>
          {view.phase === 'AUCTION' || view.lot ? (
            <div className="order-2 flex min-w-0 flex-col gap-6 lg:order-none lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <div className={mobileTab === 'SQUADS' ? 'block' : 'hidden lg:block'}>
                <SquadBoards
                  view={view}
                  squads={squads.data?.franchises ?? []}
                  teams={teamList}
                  myFranchise={myFranchise}
                  owners={owners}
                />
              </div>
              <div className={mobileTab === 'PLAYERS' ? 'block' : 'hidden lg:block'}>
                <PlayersList
                  data={auctionPlayers.data}
                  teams={teamList}
                  myFranchise={myFranchise}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : status.kind === 'connecting' || status.kind === 'reconnecting' ? (
        <Loading label="Entering the room" />
      ) : null}
      <div>
        <Link to={`/league/${leagueId}`} className="text-ink-muted underline hover:text-ink">
          Back to the lobby
        </Link>
      </div>
      {threeD ? (
        <SeasonTimed
          {...threeD}
          ownerOf={(id) => l?.franchises.find((f) => f.franchiseId === id)?.owner?.displayName}
          onClose={() => setThreeD(null)}
        />
      ) : null}
      {view?.lot && !view.lot.rtm ? (
        <MobileBidBar
          playerName={view.lot.player.name}
          currentAmount={view.lot.current?.amount ?? view.lot.player.basePrice}
          option={bidOption(view, myFranchise, live)}
          onBid={bid}
        />
      ) : null}
    </div>
  );
}

function MobileBidBar({
  playerName,
  currentAmount,
  option,
  onBid,
}: {
  playerName: string;
  currentAmount: number;
  option: { amount: number | null; reason: string | null };
  onBid: (amount: number) => void;
}) {
  return (
    <div
      data-guide="bid-bar"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-night-700 bg-night-900/95 px-4 py-3 backdrop-blur lg:hidden"
      data-testid="mobile-bid-bar"
    >
      <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-ink">{playerName}</p>
          <p className="text-xs text-gold-300">Current: {formatLakh(currentAmount)}</p>
        </div>
        <Button
          className="shrink-0"
          disabled={option.reason !== null || option.amount === null}
          onClick={() => option.amount !== null && onBid(option.amount)}
        >
          {option.amount !== null ? `Bid ${formatLakh(option.amount)}` : 'Bid'}
        </Button>
      </div>
    </div>
  );
}
