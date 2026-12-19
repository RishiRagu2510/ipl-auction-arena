// The simulator preview page. Draws only; the logic is in lib.ts and @arena/sim-engine.
import {
  type BallEvent,
  type BaseRates,
  type InningsResult,
  type MatchResult,
  simulateMatch,
} from '@arena/sim-engine';
import {
  drawXIs,
  overBall,
  oversText,
  type PoolPlayer,
  type PreviewXI,
  parsePlayers,
  parseTeams,
  type RoleRatings,
  realSummary,
  summarize,
  type Team,
} from './lib';

interface EmbeddedData {
  players: string;
  teams: string;
  rates: BaseRates;
  roles: RoleRatings;
  builtAt: string;
}

const data: EmbeddedData = JSON.parse(document.getElementById('arena-data')?.textContent ?? '{}');
const POOL = parsePlayers(data.players);
const TEAMS = parseTeams(data.teams);
const RATES = data.rates;
const byId = new Map<number, PoolPlayer>(POOL.map((p) => [p.playerId, p]));
const teamOf = (id: number) => TEAMS.find((t) => t.franchiseId === id) as Team;
const nameOf = (id: number) => byId.get(id)?.name ?? `#${id}`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const app = document.getElementById('app') as HTMLElement;

const state = { home: 1, away: 6, xiSeed: 1, matchSeed: 2027 };
let xis: [PreviewXI, PreviewXI] = drawXIs(POOL, state.home, state.away, state.xiSeed, data.roles);

function dismissal(line: InningsResult['batting'][number]): string {
  if (!line.out) return 'not out';
  const b = esc(nameOf(line.out.bowler));
  switch (line.out.kind) {
    case 'bowled':
      return `b ${b}`;
    case 'caught':
      return `c (fielder) b ${b}`;
    case 'caught and bowled':
      return `c &amp; b ${b}`;
    case 'lbw':
      return `lbw b ${b}`;
    case 'stumped':
      return `st (keeper) b ${b}`;
    case 'hit wicket':
      return `hit wicket b ${b}`;
    default:
      return esc(line.out.kind);
  }
}

function eventText(e: BallEvent): { text: string; cls: string } {
  const who = `${esc(nameOf(e.bowler))} to ${esc(nameOf(e.batter))}`;
  if (e.wicket) return { text: `${who}, <b>OUT</b> (${esc(e.wicket.kind)})`, cls: 'w' };
  if (e.kind === 'WIDE')
    return {
      text: `${who}, wide${e.extras.wides > 1 ? ` (${e.extras.wides} runs)` : ''}`,
      cls: '',
    };
  const fh = e.freeHit ? ' [free hit]' : '';
  if (e.kind === 'NOBALL')
    return {
      text: `${who}, no ball${e.batRuns ? ` + ${e.batRuns} off the bat` : ''}${fh}`,
      cls: '',
    };
  if (e.extras.byes)
    return { text: `${who}, ${e.extras.byes} bye${e.extras.byes > 1 ? 's' : ''}${fh}`, cls: '' };
  if (e.extras.legbyes)
    return {
      text: `${who}, ${e.extras.legbyes} leg bye${e.extras.legbyes > 1 ? 's' : ''}${fh}`,
      cls: '',
    };
  if (e.batRuns === 4) return { text: `${who}, FOUR${fh}`, cls: 'b4' };
  if (e.batRuns === 6) return { text: `${who}, SIX${fh}`, cls: 'b6' };
  return {
    text: `${who}, ${e.batRuns === 0 ? 'no run' : `${e.batRuns} run${e.batRuns > 1 ? 's' : ''}`}${fh}`,
    cls: '',
  };
}

function commentary(m: MatchResult, inningsNo: 1 | 2): string {
  const out: string[] = [];
  let over = -1;
  let fair = 0;
  for (const e of m.events.filter((x) => x.innings === inningsNo)) {
    if (e.over !== over) {
      over = e.over;
      fair = 0;
    }
    if (e.kind === 'LEGAL') fair++;
    const { text, cls } = eventText(e);
    out.push(
      `<div class="${cls}">${overBall(e.over, e.kind === 'LEGAL' ? fair : fair + 1)} &nbsp;${text}</div>`,
    );
  }
  return out.join('');
}

function inningsCard(m: MatchResult, i: 0 | 1, xi: PreviewXI): string {
  const inn = m.innings[i];
  const t = teamOf(inn.franchiseId);
  const batted = new Set(inn.batting.map((b) => b.playerId));
  const dnb = xi.players.filter((p) => !batted.has(p.playerId)).map((p) => esc(p.name));
  const ex = inn.extras;
  const exTotal = ex.wides + ex.noballs + ex.byes + ex.legbyes;
  const bat = inn.batting
    .map(
      (b) =>
        `<tr><td>${esc(nameOf(b.playerId))}</td><td class="how l">${dismissal(b)}</td><td><b>${b.runs}</b></td><td>${b.balls}</td><td>${b.fours}</td><td>${b.sixes}</td><td>${b.balls ? ((100 * b.runs) / b.balls).toFixed(1) : '-'}</td></tr>`,
    )
    .join('');
  const bowl = inn.bowling
    .map(
      (b) =>
        `<tr><td>${esc(nameOf(b.playerId))}</td><td>${oversText(b.legalBalls)}</td><td>${b.runs}</td><td><b>${b.wickets}</b></td><td>${b.legalBalls ? ((6 * b.runs) / b.legalBalls).toFixed(2) : '-'}</td><td>${b.wides}</td><td>${b.noballs}</td></tr>`,
    )
    .join('');
  const fow = inn.fallOfWickets
    .map((f) => `${f.runs}-${f.wicket} (${esc(nameOf(f.playerOut))}, ${oversText(f.legalBalls)})`)
    .join(', ');
  return `<section class="panel">
    <div class="inn-head" style="--team:${t.primary}"><b>${esc(t.name)}</b><span>${inn.runs}/${inn.wickets} <small style="font-size:12px;color:var(--muted)">(${oversText(inn.legalBalls)} ov)</small></span></div>
    <table><tr><th>Batter</th><th class="l"></th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr>${bat}</table>
    <p class="note">Extras ${exTotal} (wd ${ex.wides}, nb ${ex.noballs}, b ${ex.byes}, lb ${ex.legbyes})${dnb.length ? ` · Did not bat: ${dnb.join(', ')}` : ''}</p>
    ${fow ? `<p class="note">Fall of wickets: ${fow}</p>` : ''}
    <table style="margin-top:10px"><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>Econ</th><th>Wd</th><th>Nb</th></tr>${bowl}</table>
    <details><summary>Ball by ball</summary><div class="comm">${commentary(m, (i + 1) as 1 | 2)}</div></details>
  </section>`;
}

function resultText(m: MatchResult): string {
  const r = m.result;
  if (r.kind === 'NO_RESULT') return 'No result';
  if (r.kind === 'TIE') {
    const overs = m.superOvers
      .map((so) =>
        so.innings
          .map((i) => `${esc(teamOf(i.franchiseId).name)} ${i.runs}/${i.wickets}`)
          .join(' v '),
      )
      .join('; ');
    return `Match tied · ${esc(teamOf(r.winner).name)} win the Super Over <small>(${overs})</small>`;
  }
  const w = esc(teamOf(r.winner).name);
  return r.byRuns !== undefined
    ? `${w} won by ${r.byRuns} run${r.byRuns === 1 ? '' : 's'}`
    : `${w} won by ${r.byWickets} wicket${r.byWickets === 1 ? '' : 's'}`;
}

function xiList(xi: PreviewXI): string {
  const t = teamOf(xi.sheet.franchiseId);
  return `<div><div class="inn-head" style="--team:${t.primary}"><b>${esc(t.name)}</b><span></span></div><div class="xi">${xi.players
    .map(
      (p) =>
        `<div><span class="role">${p.role}</span>${esc(p.name)} <span class="role">${data.roles[p.role].bat}/${data.roles[p.role].bowl}</span>${p.isOverseas ? ` <span class="role">(${esc(p.country)})</span>` : ''}</div>`,
    )
    .join('')}</div></div>`;
}

const teamOptions = (selected: number) =>
  TEAMS.map(
    (t) =>
      `<option value="${t.franchiseId}"${t.franchiseId === selected ? ' selected' : ''}>${esc(t.name)}</option>`,
  ).join('');

function render(match?: MatchResult): void {
  app.innerHTML = `
  <section class="panel">
    <h2>Match</h2>
    <div class="controls">
      <label>Home<select id="home">${teamOptions(state.home)}</select></label>
      <label>Away<select id="away">${teamOptions(state.away)}</select></label>
      <label>XI draw seed<input id="xiSeed" type="number" min="0" max="4294967295" value="${state.xiSeed}"></label>
      <label>Match seed<input id="matchSeed" type="number" min="0" max="4294967295" value="${state.matchSeed}"></label>
      <button id="play">Play match</button>
      <button id="newSeed" class="secondary">New match seed</button>
    </div>
    <p class="note">Squads come from the auction later; for now each XI is drawn from the 2027 auction pool (4 batters, a keeper, 2 all-rounders, 2 pace, 2 spin, at most 4 overseas). The same seeds always give the same match.</p>
  </section>
  ${
    match
      ? `<section class="panel"><div class="result">${resultText(match)}<small>Toss: ${esc(teamOf(match.toss.winner).name)} chose to ${match.toss.choseTo.toLowerCase()} first · match seed ${match.seed}</small></div></section>
  <div class="grid2">${inningsCard(match, 0, match.innings[0].franchiseId === xis[0].sheet.franchiseId ? xis[0] : xis[1])}${inningsCard(match, 1, match.innings[1].franchiseId === xis[0].sheet.franchiseId ? xis[0] : xis[1])}</div>`
      : ''
  }
  <section class="panel"><h2>Playing XIs</h2><div class="grid2">${xiList(xis[0])}${xiList(xis[1])}</div></section>
  <section class="panel">
    <h2>Many matches</h2>
    <div class="controls"><label>Matches<select id="runs"><option>100</option><option selected>1000</option><option>5000</option></select></label><button id="many">Run</button></div>
    <div id="stats"></div>
  </section>`;
  bind();
}

function readControls(): boolean {
  const get = (id: string) => Number((document.getElementById(id) as HTMLInputElement).value);
  const [home, away, xiSeed, matchSeed] = [
    get('home'),
    get('away'),
    get('xiSeed'),
    get('matchSeed'),
  ];
  const valid = (s: number) => Number.isInteger(s) && s >= 0 && s <= 0xffffffff;
  if (home === away) {
    alert('Pick two different teams.');
    return false;
  }
  if (!valid(xiSeed) || !valid(matchSeed)) {
    alert('Seeds are whole numbers from 0 to 4294967295.');
    return false;
  }
  if (home !== state.home || away !== state.away || xiSeed !== state.xiSeed)
    xis = drawXIs(POOL, home, away, xiSeed, data.roles);
  Object.assign(state, { home, away, xiSeed, matchSeed });
  return true;
}

const play = () =>
  simulateMatch({ seed: state.matchSeed, home: xis[0].sheet, away: xis[1].sheet, rates: RATES });

/** Percentage difference to 1 decimal, never "-0.0". */
const pct = (sim: number, real: number) => {
  const d = Number((((sim - real) / real) * 100).toFixed(1));
  return (d === 0 ? 0 : d).toFixed(1);
};

function statsTable(n: number, matches: MatchResult[]): string {
  const s = summarize(matches);
  const r = realSummary(RATES);
  const row = (label: string, sim: number, real: number | undefined, digits = 1) => {
    const off = real === undefined ? '' : Math.abs(sim - real) / real <= 0.05 ? 'ok' : 'off';
    return `<tr><td>${label}</td><td>${sim.toFixed(digits)}</td><td>${real === undefined ? '-' : real.toFixed(digits)}</td><td class="${off}">${real === undefined ? '' : `${pct(sim, real)}%`}</td></tr>`;
  };
  return `<table style="margin-top:12px"><tr><th>${n} simulated matches</th><th>Simulated</th><th>Real IPL 2023-26</th><th>Difference</th></tr>
    ${row('First-innings runs', s.firstInningsRuns, r.firstInningsRuns)}
    ${row('First-innings wickets', s.firstInningsWickets, r.firstInningsWickets, 2)}
    ${row('Runs per over, powerplay (1-6)', s.runsPerOver.powerplay, r.runsPerOver.powerplay, 2)}
    ${row('Runs per over, middle (7-15)', s.runsPerOver.middle, r.runsPerOver.middle, 2)}
    ${row('Runs per over, death (16-20)', s.runsPerOver.death, r.runsPerOver.death, 2)}
    ${row('First innings all out %', s.firstAllOutPct, r.firstAllOutPct)}
    ${row('Second innings all out %', s.secondAllOutPct, r.secondAllOutPct)}
    ${row('Ties %', s.tiePct, undefined, 2)}
    ${row('Chasing side wins %', s.chasingWinPct, undefined)}
  </table><p class="note">Green: within 5% of the real figure. Known v0 gap: no chase pressure, so chasing sides are bowled out less often than in real IPL.</p>`;
}

function bind(): void {
  document.getElementById('play')?.addEventListener('click', () => {
    if (readControls()) render(play());
  });
  document.getElementById('newSeed')?.addEventListener('click', () => {
    (document.getElementById('matchSeed') as HTMLInputElement).value = String(
      crypto.getRandomValues(new Uint32Array(1))[0],
    );
    if (readControls()) render(play());
  });
  document.getElementById('many')?.addEventListener('click', () => {
    if (!readControls()) return;
    const n = Number((document.getElementById('runs') as HTMLSelectElement).value);
    const btn = document.getElementById('many') as HTMLButtonElement;
    const out = document.getElementById('stats') as HTMLElement;
    btn.disabled = true;
    const matches: MatchResult[] = [];
    const step = () => {
      const stop = Math.min(n, matches.length + 100);
      for (let i = matches.length; i < stop; i++) {
        matches.push(
          simulateMatch({
            seed: (state.matchSeed + i) >>> 0,
            home: xis[0].sheet,
            away: xis[1].sheet,
            rates: RATES,
          }),
        );
      }
      out.innerHTML = `<p class="note">Simulating… ${matches.length} of ${n}</p>`;
      if (matches.length < n) setTimeout(step, 0);
      else {
        out.innerHTML = statsTable(n, matches);
        btn.disabled = false;
      }
    };
    step();
  });
}

render(play());
