// A league member during matchdays, for the load runner (ROADMAP P7-01; docs/adr/0055): refetches
// the matches view on the room events the web page refetches on, submits a lineup and presses
// ready (simulate quickly) after a person's pause, chats now and then, and reads the table and
// history. Every call is timed; a 5xx or a
// network failure is a problem, a 4xx is counted by code (some are expected when a step closes).
import { readFileSync } from 'node:fs';
import { aiLineup, type Role } from '@arena/rules';
import { httpClient } from './accounts';
import type { RoomClient } from './room-client';

const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Owners never see ratings: they judge players by role, here the approved role values. */
const ROLES: Record<Role, { bat: number; bowl: number }> = JSON.parse(
  readFileSync(new URL('../../../data/out/role-ratings-v1.json', import.meta.url), 'utf8'),
).roles;
type SquadPlayer = { playerId: number; role: Role; isOverseas: boolean };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface CallStats {
  ms: Map<string, number[]>;
  refused: Map<string, number>;
  /** Server errors and network failures, with when they happened (ms since the epoch). */
  failures: Array<{ at: number; what: string }>;
}
export const newStats = (): CallStats => ({ ms: new Map(), refused: new Map(), failures: [] });

export class MatchdayOwner {
  private stopped = false;
  lineups = 0;
  readies = 0;
  chats = 0;
  constructor(
    private readonly base: string,
    private readonly cookie: string,
    private readonly leagueId: string,
    private readonly room: RoomClient,
    private readonly stats: CallStats,
  ) {}

  private async call(name: string, method: string, path: string, body?: unknown) {
    const t = Date.now();
    try {
      const r = await httpClient(this.base)(method, `/api${path}`, this.cookie, body);
      const list = this.stats.ms.get(name) ?? [];
      list.push(Date.now() - t);
      this.stats.ms.set(name, list);
      if (r.status >= 500) this.stats.failures.push({ at: t, what: `${name} ${r.status}` });
      else if (r.status >= 400) {
        const code = `${name} ${r.status} ${(r.body as { error?: { code?: string } })?.error?.code ?? ''}`;
        this.stats.refused.set(code, (this.stats.refused.get(code) ?? 0) + 1);
      }
      return r;
    } catch (e) {
      this.stats.failures.push({
        at: t,
        what: `${name} ${e instanceof Error ? e.message : 'failed'}`,
      });
      return null;
    }
  }

  async seasonId(): Promise<string | null> {
    const r = await this.call('league', 'GET', `/leagues/${this.leagueId}`);
    return (r?.body as { seasonId?: string } | null)?.seasonId ?? null;
  }

  /** Plays until stopped or the season is over, refetching on room events as the web page does. */
  async play(seasonId: string, done: () => boolean) {
    let dirty = true;
    let wake: (() => void) | null = null;
    let refreshTable = false;
    // The web room page refetches the matches view on these events (frontend/web/src/pages/room.tsx).
    this.room.onChange = (_c, e) => {
      const live =
        e.type === 'live.window' && (e.payload as { innings?: unknown }).innings === null;
      if (
        e.type === 'matches.step' ||
        e.type === 'matches.progress' ||
        e.type === 'matches.played' ||
        live
      ) {
        dirty = true;
        if (e.type === 'matches.played') refreshTable = true;
        wake?.();
      }
    };
    let nextChat = Date.now() + rand(10_000, 40_000);
    let nextHistory = Date.now() + rand(20_000, 60_000);
    while (!this.stopped && !done()) {
      if (!dirty)
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, 15_000); // a safety refresh, as if the person tapped the page
        });
      wake = null;
      dirty = false;
      if (this.stopped || done()) break;
      const r = await this.call('matches', 'GET', `/seasons/${seasonId}/matches`);
      const v =
        r?.status === 200
          ? (r.body as {
              status: string;
              step: string | null;
              me: {
                fixture: unknown;
                lineup: unknown;
                lineupSource: string | null;
                isReady: boolean;
                squad: SquadPlayer[];
              } | null;
            })
          : null;
      if (v?.status === 'RUNNING' && v.me?.fixture) {
        if (v.step === 'LINEUPS' && v.me.lineupSource !== 'OWNER') {
          await sleep(rand(2_000, 8_000)); // a person looks at the squad first
          // Last matchday's XI if there is one, else an XI picked by role.
          const lineup =
            v.me.lineup ??
            aiLineup(v.me.squad.map((p) => ({ ...p, ...ROLES[p.role], lastPrice: 0 })));
          const put = await this.call('lineup', 'PUT', `/seasons/${seasonId}/lineup`, lineup);
          if (put?.status === 200) this.lineups++;
        }
        if (v.step === 'READY' && !v.me.isReady) {
          await sleep(rand(1_000, 5_000));
          const ok = await this.call('ready', 'POST', `/seasons/${seasonId}/ready`, {
            mode: 'QUICK',
          });
          if (ok?.status === 204) this.readies++;
        }
      }
      if (refreshTable) {
        refreshTable = false;
        await this.call('table', 'GET', `/seasons/${seasonId}/table`);
      }
      if (Date.now() > nextChat) {
        this.room.send('chat.send', { body: 'Good game, well played everyone' });
        this.chats++;
        nextChat = Date.now() + rand(20_000, 40_000);
      }
      if (Date.now() > nextHistory) {
        await this.call('history', 'GET', `/leagues/${this.leagueId}/history/1`);
        nextHistory = Date.now() + rand(30_000, 60_000);
      }
    }
  }

  stop() {
    this.stopped = true;
  }
}
