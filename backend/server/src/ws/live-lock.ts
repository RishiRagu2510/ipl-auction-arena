// The one-live-room-at-a-time lock (README "One live room at a time"; docs/adr/0019). One key per
// account holds the league and the connection that has the live seat. Taking it is atomic:
//   free, or held by this same connection  -> taken
//   held for the same league by another    -> moved here (the newest tab takes the seat)
//   held for another league                -> busy (refused, naming that league), or moved here when
//                                             the person asks for it (docs/adr/0097)
// The key expires unless the holding process refreshes it, so a crashed process frees it.
import type { ValkeyClient } from '../valkey/client';

const TAKE = `
local cur = redis.call('GET', KEYS[1])
if cur then
  local sep = string.find(cur, '|', 1, true)
  local league, conn = string.sub(cur, 1, sep - 1), string.sub(cur, sep + 1)
  if conn ~= ARGV[2] and league ~= ARGV[1] and ARGV[4] ~= '1' then return {'busy', league} end
  redis.call('SET', KEYS[1], ARGV[1] .. '|' .. ARGV[2], 'PX', ARGV[3])
  if conn ~= ARGV[2] then return {'moved', conn} end
  return {'taken', ''}
end
redis.call('SET', KEYS[1], ARGV[1] .. '|' .. ARGV[2], 'PX', ARGV[3])
return {'taken', ''}`;

// Refresh or release only if this connection still holds the seat.
const REFRESH = `
local cur = redis.call('GET', KEYS[1])
if cur and string.sub(cur, -string.len(ARGV[1])) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return 0`;
const RELEASE = `
local cur = redis.call('GET', KEYS[1])
if cur and string.sub(cur, -string.len(ARGV[1])) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`;

export type TakeResult =
  { kind: 'taken' } | { kind: 'moved'; fromConn: string } | { kind: 'busy'; leagueId: string };

export class LiveLock {
  constructor(
    private readonly valkey: ValkeyClient,
    private readonly prefix: string,
    readonly ttlMs: number,
  ) {}

  private key(userId: string) {
    return `${this.prefix}:live:${userId}`;
  }

  async take(userId: string, leagueId: string, connId: string, move = false): Promise<TakeResult> {
    const [kind, other] = (await this.valkey.eval(
      TAKE,
      1,
      this.key(userId),
      leagueId,
      connId,
      this.ttlMs,
      move ? '1' : '0',
    )) as [string, string];
    if (kind === 'busy') return { kind, leagueId: other };
    if (kind === 'moved') return { kind, fromConn: other };
    return { kind: 'taken' };
  }

  /** False when another connection holds the seat now. */
  async refresh(userId: string, connId: string): Promise<boolean> {
    return (await this.valkey.eval(REFRESH, 1, this.key(userId), `|${connId}`, this.ttlMs)) === 1;
  }

  async release(userId: string, connId: string): Promise<void> {
    await this.valkey.eval(RELEASE, 1, this.key(userId), `|${connId}`);
  }
}
