// The auction's Valkey scripts (README "Simultaneous bids"; docs/adr/0020). Valkey runs one script
// at a time, so each bid, tick, pause or resume is atomic: it changes the lot, appends the room
// event (stream entry 0-<seq>) and the ledger entry together, or does nothing.
//
// KEYS: 1 state hash, 2 lots list, 3 franchises hash, 4 room stream, 5 room seq, 6 due zset,
//       7 ledger stream, 8 players won (hash: franchise -> ids), 9 bot franchises (set),
//       10 hand-overs waiting for the next lot (hash: franchise -> human|bot), 11 bot turns (zset),
//       12 main-round lots that went unsold (list, for the accelerated round)
//       (13 for BID: the command's cached answer)
// A lot entry is lotId|accelerated lotId|playerId|base|overseas|role|summary JSON; the second id
// is used if the player comes up again in the accelerated round (empty in that round).
// ARGV: 1 league id, 2 room stream length kept, then the script's own arguments.
// Clock: Valkey's own TIME, the one clock every process agrees on.

const PRELUDE = `
local S, LOTS, FR, STREAM, SEQ, DUE, LEDGER = KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5], KEYS[6], KEYS[7]
local WON, BOTS, HANDOVER, BOTDUE, UNSOLD = KEYS[8], KEYS[9], KEYS[10], KEYS[11], KEYS[12]
local LEAGUE, KEEP = ARGV[1], ARGV[2]
local t = redis.call('TIME')
local NOW = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local function num(v) return tonumber(v) or 0 end
local function get(f) return redis.call('HGET', S, f) end
local function fmt(n) return string.format('%d', n) end
-- The bid step at a price, in lakh (shared/rules bidIncrement; a test keeps them equal).
local function incr(p)
  if p < 100 then return 5 elseif p < 200 then return 10 elseif p < 500 then return 20 end
  return 25
end
local function emit(kind, payload)
  local seq = redis.call('INCR', SEQ)
  local ev = '{"v":1,"seq":' .. seq .. ',"at":' .. fmt(NOW) .. ',"type":"' .. kind .. '","payload":' .. payload .. '}'
  redis.call('XADD', STREAM, 'MAXLEN', '~', KEEP, '0-' .. seq, 'e', ev)
  return seq
end
local function ledger(kind, data)
  redis.call('XADD', LEDGER, '*', 'league', LEAGUE, 'room', get('roomId'), 'kind', kind, 'at', fmt(NOW), 'data', data)
end
-- When the worker should look again: going once at 6 s left (if the timer is longer), going
-- twice at 3 s left, then the deadline.
local function nextAction(deadline, stage, timerMs)
  if stage == 0 and timerMs > 6000 then return deadline - 6000 end
  if stage <= 1 then return deadline - 3000 end
  return deadline
end
local function parseLot(e)
  return string.match(e, '^([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$')
end
local function lotEntry(n)
  local lotId, accId, playerId, base, os, role, summary = parseLot(redis.call('LINDEX', LOTS, n - 1))
  return lotId, playerId, base, os, summary
end
-- Bots take their turn after a pause the caller drew (random 1 to 2 s; owner decision).
local function botTurn(thinkMs)
  if redis.call('SCARD', BOTS) > 0 then redis.call('ZADD', BOTDUE, NOW + tonumber(thinkMs), LEAGUE) end
end
`;

/**
 * ARGV 3..: seasonNo, roomId, timerMs, gapMs, lotsClosed, seed, accelerated round on (1/0), round,
 * main-round unsold lots so far (comma list), franchise count,
 * (id, purse, squad, overseas, isBot, players won as a comma list)..., lot entries...
 */
export const INIT = `${PRELUDE}
if redis.call('EXISTS', S) == 1 then return 'exists' end
local nFr = tonumber(ARGV[12])
for i = 0, nFr - 1 do
  local b = 13 + i * 6
  redis.call('HSET', FR, 'purse:' .. ARGV[b], ARGV[b + 1], 'squad:' .. ARGV[b], ARGV[b + 2], 'os:' .. ARGV[b], ARGV[b + 3])
  if ARGV[b + 4] == '1' then redis.call('SADD', BOTS, ARGV[b]) end
  if ARGV[b + 5] ~= '' then redis.call('HSET', WON, ARGV[b], ARGV[b + 5]) end
end
local first = 13 + nFr * 6
for lot in string.gmatch(ARGV[11], '[^,]+') do redis.call('RPUSH', UNSOLD, lot) end
for i = first, #ARGV do redis.call('RPUSH', LOTS, ARGV[i]) end
redis.call('HSET', S, 'status', 'RUNNING', 'seasonNo', ARGV[3], 'roomId', ARGV[4], 'timerMs', ARGV[5], 'gapMs', ARGV[6],
  'lot', ARGV[7], 'seed', ARGV[8], 'accel', ARGV[9], 'round', ARGV[10], 'between', '1', 'nextAt', fmt(NOW),
  'price', '0', 'leader', '0', 'priceSeq', '0', 'stage', '0')
redis.call('HSET', S, 'total', redis.call('LLEN', LOTS))
redis.call('ZADD', DUE, NOW, LEAGUE)
return 'started'`;

/** ARGV 3..: franchise, amount, seenSeq, commandId, lotId, minSquad, maxSquad, maxOverseas, minBase, answerTtl, byBot, thinkMs */
export const BID = `${PRELUDE}
local CMD = KEYS[13]
local cached = redis.call('GET', CMD)
if cached then return cached end
local f, amount, seen = tonumber(ARGV[3]), tonumber(ARGV[4]), tonumber(ARGV[5])
local commandId, lotId = ARGV[6], ARGV[7]
local minSquad, maxSquad, maxOs, minBase, ttl = tonumber(ARGV[8]), tonumber(ARGV[9]), tonumber(ARGV[10]), tonumber(ARGV[11]), ARGV[12]
local byBot, thinkMs = ARGV[13] == '1', ARGV[14]
local function answer(r) redis.call('SET', CMD, r, 'EX', ttl) return r end
local function reject(code) return answer('rejected|' .. code .. '|' .. (get('price') or '0') .. '|' .. (get('priceSeq') or '0')) end
local status = get('status')
if status == 'PAUSED' then return reject('AUCTION_PAUSED') end
if status ~= 'RUNNING' or get('between') == '1' or get('lotId') ~= lotId then return reject('LOT_CLOSED') end
local deadline = num(get('deadline'))
if NOW >= deadline then return reject('LOT_CLOSED') end
-- A franchise changes hands only between lots: until then, whoever ran it at the opening bids.
if (redis.call('SISMEMBER', BOTS, f) == 1) ~= byBot then return reject('FORBIDDEN') end
if num(get('leader')) == f then return reject('ALREADY_HIGHEST_BIDDER') end
if seen < num(get('priceSeq')) then return reject('STALE_BID') end
local price, base = num(get('price')), num(get('base'))
local expected = base
if price > 0 then expected = price + incr(price) end
if amount ~= expected then
  if price == 0 and amount < base then return reject('BELOW_BASE_PRICE') end
  return reject('NOT_NEXT_INCREMENT')
end
local squad = num(redis.call('HGET', FR, 'squad:' .. f))
local os = num(redis.call('HGET', FR, 'os:' .. f))
local purse = num(redis.call('HGET', FR, 'purse:' .. f))
if squad >= maxSquad then return reject('SQUAD_FULL') end
if get('os') == '1' and os >= maxOs then return reject('OVERSEAS_LIMIT') end
if amount > purse then return reject('PURSE_EXCEEDED') end
local need = minSquad - (squad + 1)
if need < 0 then need = 0 end
if amount > purse - minBase * need then return reject('ABOVE_MAX_BID') end
local timerMs = num(get('timerMs'))
local newDeadline = NOW + timerMs
redis.call('HSET', S, 'price', amount, 'leader', f, 'deadline', fmt(newDeadline), 'stage', '0')
local seq = emit('bid.placed', '{"lotId":"' .. lotId .. '","franchiseId":' .. f .. ',"amount":' .. amount .. ',"deadline":' .. fmt(newDeadline) .. '}')
redis.call('HSET', S, 'priceSeq', seq)
redis.call('ZADD', DUE, nextAction(newDeadline, 0, timerMs), LEAGUE)
botTurn(thinkMs)
ledger('bid', '{"id":"' .. commandId .. '","lot":' .. get('lot') .. ',"franchise":' .. f .. ',"amount":' .. amount .. ',"seq":' .. seq .. '}')
return answer('accepted|' .. seq)`;

/** ARGV 3: the bots' thinking pause for a newly opened lot, in ms. */
export const TICK = `${PRELUDE}
local status = get('status')
if status ~= 'RUNNING' then redis.call('ZREM', DUE, LEAGUE) redis.call('ZREM', BOTDUE, LEAGUE) return 'idle' end
local timerMs = num(get('timerMs'))
if get('between') == '1' then
  local nextAt = num(get('nextAt'))
  if NOW < nextAt then redis.call('ZADD', DUE, nextAt, LEAGUE) return 'wait' end
  local lot = num(get('lot')) + 1
  if lot > num(get('total')) and get('round') == '1' and get('accel') == '1' and redis.call('LLEN', UNSOLD) > 0 then
    -- The main sets are done: every unsold player comes up once more, in his first order.
    local again, data = redis.call('LRANGE', UNSOLD, 0, -1), {}
    local total = num(get('total'))
    for i, n in ipairs(again) do
      local lotId, accId, playerId, base, os, role, summary = parseLot(redis.call('LINDEX', LOTS, tonumber(n) - 1))
      redis.call('RPUSH', LOTS, accId .. '||' .. playerId .. '|' .. base .. '|' .. os .. '|' .. role .. '|' .. summary)
      data[#data + 1] = '[' .. (total + i) .. ',"' .. accId .. '",' .. playerId .. ']'
    end
    redis.call('DEL', UNSOLD)
    redis.call('HSET', S, 'round', '2', 'total', redis.call('LLEN', LOTS), 'nextAt', fmt(NOW))
    emit('auction.accelerated', '{"lots":' .. #again .. '}')
    ledger('accelerated', '{"lots":[' .. table.concat(data, ',') .. ']}')
    redis.call('ZADD', DUE, NOW, LEAGUE)
    return 'accelerated'
  end
  if lot > num(get('total')) then
    redis.call('HSET', S, 'status', 'FINISHED')
    redis.call('ZREM', DUE, LEAGUE)
    redis.call('ZREM', BOTDUE, LEAGUE)
    emit('auction.finished', '{"seasonNo":' .. get('seasonNo') .. '}')
    ledger('finished', '{}')
    return 'finished'
  end
  -- The safe point: hand-overs between people and bots take effect as the next lot opens.
  local moves = redis.call('HGETALL', HANDOVER)
  for i = 1, #moves, 2 do
    if moves[i + 1] == 'human' then redis.call('SREM', BOTS, moves[i]) else redis.call('SADD', BOTS, moves[i]) end
  end
  redis.call('DEL', HANDOVER)
  local lotId, playerId, base, os, summary = lotEntry(lot)
  local deadline = NOW + timerMs
  redis.call('HSET', S, 'lot', lot, 'between', '0', 'lotId', lotId, 'player', playerId, 'base', base, 'os', os,
    'price', '0', 'leader', '0', 'deadline', fmt(deadline), 'stage', '0')
  local seq = emit('lot.opened', '{"lotId":"' .. lotId .. '","player":' .. summary .. ',"deadline":' .. fmt(deadline) .. ',"arenaRecord":null}')
  redis.call('HSET', S, 'priceSeq', seq)
  redis.call('ZADD', DUE, nextAction(deadline, 0, timerMs), LEAGUE)
  botTurn(ARGV[3])
  return 'opened'
end
local deadline, stage = num(get('deadline')), num(get('stage'))
local lotId = get('lotId')
if NOW >= deadline then
  local leader, price, playerId, lot = num(get('leader')), num(get('price')), get('player'), get('lot')
  if leader > 0 then
    redis.call('HINCRBY', FR, 'purse:' .. leader, -price)
    redis.call('HINCRBY', FR, 'squad:' .. leader, 1)
    if get('os') == '1' then redis.call('HINCRBY', FR, 'os:' .. leader, 1) end
    local won = redis.call('HGET', WON, tostring(leader))
    if won then won = won .. ',' .. playerId else won = playerId end
    redis.call('HSET', WON, tostring(leader), won)
    local source = 'AUCTION'
    if get('round') == '2' then source = 'ACCELERATED' end
    emit('lot.sold', '{"lotId":"' .. lotId .. '","playerId":' .. playerId .. ',"franchiseId":' .. leader .. ',"price":' .. price .. ',"source":"' .. source .. '"}')
    ledger('sold', '{"lot":' .. lot .. ',"franchise":' .. leader .. ',"price":' .. price .. '}')
  else
    emit('lot.unsold', '{"lotId":"' .. lotId .. '","playerId":' .. playerId .. '}')
    if get('round') == '1' then redis.call('RPUSH', UNSOLD, lot) end
    ledger('unsold', '{"lot":' .. lot .. '}')
  end
  local nextAt = NOW + num(get('gapMs'))
  redis.call('ZREM', BOTDUE, LEAGUE)
  redis.call('HSET', S, 'between', '1', 'nextAt', fmt(nextAt))
  redis.call('ZADD', DUE, nextAt, LEAGUE)
  return 'closed'
end
if stage < 2 and NOW >= deadline - 3000 then
  redis.call('HSET', S, 'stage', '2')
  emit('lot.going', '{"lotId":"' .. lotId .. '","stage":"TWICE"}')
  redis.call('ZADD', DUE, deadline, LEAGUE)
  return 'twice'
end
if stage < 1 and timerMs > 6000 and NOW >= deadline - 6000 then
  redis.call('HSET', S, 'stage', '1')
  emit('lot.going', '{"lotId":"' .. lotId .. '","stage":"ONCE"}')
  redis.call('ZADD', DUE, deadline - 3000, LEAGUE)
  return 'once'
end
redis.call('ZADD', DUE, nextAction(deadline, stage, timerMs), LEAGUE)
return 'wait'`;

export const PAUSE = `${PRELUDE}
if get('status') ~= 'RUNNING' then return get('status') or 'none' end
local left
if get('between') == '1' then left = num(get('nextAt')) - NOW else left = num(get('deadline')) - NOW end
if left < 0 then left = 0 end
redis.call('HSET', S, 'status', 'PAUSED', 'remaining', left)
redis.call('ZREM', DUE, LEAGUE)
redis.call('ZREM', BOTDUE, LEAGUE)
emit('auction.paused', '{}')
return 'paused'`;

/** ARGV 3: the bots' thinking pause, in ms. */
export const RESUME = `${PRELUDE}
if get('status') ~= 'PAUSED' then return get('status') or 'none' end
local at = NOW + num(get('remaining'))
local deadline = 'null'
if get('between') == '1' then
  redis.call('HSET', S, 'nextAt', fmt(at))
  redis.call('ZADD', DUE, at, LEAGUE)
else
  redis.call('HSET', S, 'deadline', fmt(at))
  redis.call('ZADD', DUE, nextAction(at, num(get('stage')), num(get('timerMs'))), LEAGUE)
  botTurn(ARGV[3])
  deadline = fmt(at)
end
redis.call('HSET', S, 'status', 'RUNNING')
emit('auction.resumed', '{"deadline":' .. deadline .. '}')
return 'resumed'`;

/** KEYS: 1 due zset. ARGV: 1 limit. The leagues whose next step is due by Valkey's clock. */
export const DUE_NOW = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
return redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', now, 'LIMIT', 0, tonumber(ARGV[1]))`;

/** For the parity test: the Lua bid step at each price in ARGV. */
export const INCREMENTS = `${PRELUDE}
local out = {}
for i = 3, #ARGV do out[#out + 1] = incr(tonumber(ARGV[i])) end
return out`;

/** ARGV 3: franchise, 4: human|bot. Waits for the next lot if an auction is running. */
export const HANDOVER = `${PRELUDE}
local status = get('status')
if not status or status == 'FINISHED' then return 'none' end
redis.call('HSET', HANDOVER, ARGV[3], ARGV[4])
return 'waiting'`;

/** KEYS: 1 bot turns zset. ARGV: 1 limit. Takes the due bot turns: each is taken by one worker only. */
export const BOT_TURNS = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local due = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', now, 'LIMIT', 0, tonumber(ARGV[1]))
for _, id in ipairs(due) do redis.call('ZREM', KEYS[1], id) end
return due`;
