// Failed-join counters in Valkey (README "Wrong code or password"; docs/adr/0017). One Lua script
// counts both limits atomically, so simultaneous failures cannot slip past a limit.
import {
  type AttemptRule,
  JOIN_LIMITS,
  type JoinAttemptKey,
  type JoinAttempts,
  networkOf,
} from '@arena/league';
import type { ValkeyClient } from './client';

// KEYS: account count, account lock, IP count, IP lock.
// ARGV: per rule (account, then IP): limit, window ms, lock ms.
const RECORD_FAILURE = `
for i = 0, 1 do
  local count, lock = KEYS[i * 2 + 1], KEYS[i * 2 + 2]
  local limit, window, lockMs = tonumber(ARGV[i * 3 + 1]), ARGV[i * 3 + 2], ARGV[i * 3 + 3]
  local n = redis.call('INCR', count)
  if n == 1 then redis.call('PEXPIRE', count, window) end
  if n >= limit then
    redis.call('SET', lock, '1', 'PX', lockMs)
    redis.call('DEL', count)
  end
end
return 1`;

export function valkeyJoinAttempts(
  client: ValkeyClient,
  rules: { account: AttemptRule; ip: AttemptRule } = JOIN_LIMITS,
  prefix = 'arena:join',
): JoinAttempts {
  const keys = (k: JoinAttemptKey) => {
    const account = `${prefix}:acct:${k.userId}:${k.roomCode}`;
    const ip = `${prefix}:ip:${networkOf(k.ip)}`;
    return {
      accountCount: `${account}:n`,
      accountLock: `${account}:lock`,
      ipCount: `${ip}:n`,
      ipLock: `${ip}:lock`,
    };
  };
  const args = (r: AttemptRule) => [r.limit, r.windowSeconds * 1000, r.lockSeconds * 1000];
  return {
    async isBlocked(k) {
      const x = keys(k);
      return (await client.exists(x.accountLock, x.ipLock)) > 0;
    },
    async recordFailure(k) {
      const x = keys(k);
      await client.eval(
        RECORD_FAILURE,
        4,
        x.accountCount,
        x.accountLock,
        x.ipCount,
        x.ipLock,
        ...args(rules.account),
        ...args(rules.ip),
      );
    },
    async clearAccount(k) {
      await client.del(keys(k).accountCount);
    },
  };
}
