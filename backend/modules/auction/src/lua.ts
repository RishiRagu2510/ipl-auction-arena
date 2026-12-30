// The auction's Valkey scripts (README "Simultaneous bids"; docs/adr/0020). Valkey runs one script
// at a time, so each bid, tick, pause or resume is atomic: it changes the lot, appends the room
// event (stream entry 0-<seq>) and the ledger entry together, or does nothing.
//
// KEYS: 1 state hash, 2 lots list, 3 franchises hash, 4 room stream, 5 room seq, 6 due zset,
//       7 ledger stream, 8 players won (hash: franchise -> ids), 9 bot franchises (set),
//       10 hand-overs waiting for the next lot (hash: franchise -> human|bot), 11 bot turns (zset),
//       12 main-round lots that went unsold (list, for the accelerated round)
//       (13 for BID: the command's cached answer)
// The franchises hash also holds each franchise's RTM cards left (cards:<id>) and, for each player
// released this season, the franchise that released him (rel:<playerId>) (P2-04, docs/adr/0033).
// During a lot's RTM steps the state hash has rtm = OFFER | RAISE, rtmFr = the holder and,
// in RAISE, rtmPrice = the price the holder named (price and leader stay the winning bid).
// A lot entry is lotId|accelerated lotId|playerId|base|overseas|role|Arena record JSON|summary
// JSON; the second id is used if the player comes up again in the accelerated round (empty in that
// round). The Arena record (P5-02) is the player's figures in this league's finished seasons, or null.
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
  local lotId, accId, playerId, base, os, role, arena, summary =
    string.match(e, '^([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$')
  if lotId then return lotId, accId, playerId, base, os, role, arena, summary end
  -- A room stored before the Arena record (P5-02) has 7 parts and no record: read it as null, so
  -- an auction already in Valkey keeps running after an upgrade.
  lotId, accId, playerId, base, os, role, summary =
    string.match(e, '^([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$')
  return lotId, accId, playerId, base, os, role, 'null', summary
end
local function lotEntry(n)
  local lotId, accId, playerId, base, os, role, arena, summary = parseLot(redis.call('LINDEX', LOTS, n - 1))
  return lotId, playerId, base, os, summary, arena
end
-- Bots take their turn after a pause the caller drew (random 1 to 2 s; owner decision).
local function botTurn(thinkMs)
  if redis.call('SCARD', BOTS) > 0 then redis.call('ZADD', BOTDUE, NOW + tonumber(thinkMs), LEAGUE) end
end
-- Why franchise f may not take the open lot at amount (shared/rules checkBid), or nil if it may.
local function refusal(f, amount, minSquad, maxSquad, maxOs, minBase)
  local squad = num(redis.call('HGET', FR, 'squad:' .. f))
  local os = num(redis.call('HGET', FR, 'os:' .. f))
  local purse = num(redis.call('HGET', FR, 'purse:' .. f))
  if squad >= maxSquad then return 'SQUAD_FULL' end
  if get('os') == '1' and os >= maxOs then return 'OVERSEAS_LIMIT' end
  if amount > purse then return 'PURSE_EXCEEDED' end
  local need = minSquad - (squad + 1)
  if need < 0 then need = 0 end
  if amount > purse - minBase * need then return 'ABOVE_MAX_BID' end
  return nil
end
-- How the open lot's winner (not an RTM holder) buys: AUCTION, or ACCELERATED in the second round.
local function bought()
  if get('round') == '2' then return 'ACCELERATED' end
  return 'AUCTION'
end
-- The open lot goes to f at price; then the gap before the next lot.
local function sell(f, price, source)
  local playerId, lot, lotId = get('player'), get('lot'), get('lotId')
  redis.call('HINCRBY', FR, 'purse:' .. f, -price)
  redis.call('HINCRBY', FR, 'squad:' .. f, 1)
  if get('os') == '1' then redis.call('HINCRBY', FR, 'os:' .. f, 1) end
  if source == 'RTM' then redis.call('HINCRBY', FR, 'cards:' .. f, -1) end
  local won = redis.call('HGET', WON, tostring(f))
  if won then won = won .. ',' .. playerId else won = playerId end
  redis.call('HSET', WON, tostring(f), won)
  emit('lot.sold', '{"lotId":"' .. lotId .. '","playerId":' .. playerId .. ',"franchiseId":' .. f .. ',"price":' .. price .. ',"source":"' .. source .. '"}')
  local rtm = ''
  if source == 'RTM' then rtm = ',"rtm":true' end
  ledger('sold', '{"lot":' .. lot .. ',"franchise":' .. f .. ',"price":' .. price .. rtm .. '}')
  local nextAt = NOW + num(get('gapMs'))
  redis.call('ZREM', BOTDUE, LEAGUE)
  redis.call('HSET', S, 'between', '1', 'nextAt', fmt(nextAt), 'rtm', '', 'rtmFr', '0')
  redis.call('ZADD', DUE, nextAt, LEAGUE)
  return 'closed'
end
-- How long each RTM step lasts: the bid timer unless the auction set its own (development).
local function rtmMs()
  local r = num(get('rtmMs'))
  if r > 0 then return r end
  return num(get('timerMs'))
end
-- The price the holder named.
local function rtmNamed() return math.max(num(get('rtmPrice')), num(get('price'))) end
local function rtmDecided(used)
  local u = 'false'
  if used then u = 'true' end
  emit('rtm.decided', '{"lotId":"' .. get('lotId') .. '","used":' .. u .. '}')
end
`;

/**
 * ARGV 3..: seasonNo, roomId, timerMs, gapMs, lotsClosed, seed, accelerated round on (1/0), round,
 * main-round unsold lots so far (comma list), RTM step ms, released players (comma list of playerId:franchise),
 * franchise count, (id, purse, squad, overseas, isBot, players won as a comma list, RTM cards left)...,
 * lot entries...
 */
export const INIT = `${PRELUDE}
if redis.call('EXISTS', S) == 1 then return 'exists' end
for pair in string.gmatch(ARGV[13], '[^,]+') do
  local pid, f = string.match(pair, '^(%d+):(%d+)$')
  redis.call('HSET', FR, 'rel:' .. pid, f)
end
local nFr = tonumber(ARGV[14])
for i = 0, nFr - 1 do
  local b = 15 + i * 7
  redis.call('HSET', FR, 'purse:' .. ARGV[b], ARGV[b + 1], 'squad:' .. ARGV[b], ARGV[b + 2], 'os:' .. ARGV[b], ARGV[b + 3],
    'cards:' .. ARGV[b], ARGV[b + 6])
  if ARGV[b + 4] == '1' then redis.call('SADD', BOTS, ARGV[b]) end
  if ARGV[b + 5] ~= '' then redis.call('HSET', WON, ARGV[b], ARGV[b + 5]) end
end
local first = 15 + nFr * 7
for lot in string.gmatch(ARGV[11], '[^,]+') do redis.call('RPUSH', UNSOLD, lot) end
for i = first, #ARGV do redis.call('RPUSH', LOTS, ARGV[i]) end
redis.call('HSET', S, 'status', 'RUNNING', 'seasonNo', ARGV[3], 'roomId', ARGV[4], 'timerMs', ARGV[5], 'gapMs', ARGV[6],
  'lot', ARGV[7], 'seed', ARGV[8], 'accel', ARGV[9], 'round', ARGV[10], 'between', '1', 'nextAt', fmt(NOW),
  'price', '0', 'leader', '0', 'priceSeq', '0', 'stage', '0', 'rtm', '', 'rtmFr', '0', 'rtmMs', ARGV[12])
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
-- Bidding is over once the RTM steps begin.
if (get('rtm') or '') ~= '' then return reject('LOT_CLOSED') end
local deadline = num(get('deadline'))
if NOW >= deadline then return reject('LOT_CLOSED') end
-- A franchise changes hands only between lots: until then, whoever ran it at the opening bids.
if (redis.call('SISMEMBER', BOTS, f) == 1) ~= byBot then return reject('FORBIDDEN') end
if num(get('leader')) == f then return reject('ALREADY_HIGHEST_BIDDER') end
if seen < num(get('priceSeq')) then return reject('STALE_BID') end
local price, base = num(get('price')), num(get('base'))
local expected = base
if price > 0 then expected = price + incr(price) end
if amount < expected then
  if price == 0 and amount < base then return reject('BELOW_BASE_PRICE') end
  return reject('NOT_NEXT_INCREMENT')
end
local refused = refusal(f, amount, minSquad, maxSquad, maxOs, minBase)
if refused then return reject(refused) end
local timerMs = num(get('timerMs'))
local newDeadline = NOW + timerMs
redis.call('HSET', S, 'price', amount, 'leader', f, 'deadline', fmt(newDeadline), 'stage', '0')
local seq = emit('bid.placed', '{"lotId":"' .. lotId .. '","franchiseId":' .. f .. ',"amount":' .. amount .. ',"deadline":' .. fmt(newDeadline) .. '}')
redis.call('HSET', S, 'priceSeq', seq)
redis.call('ZADD', DUE, nextAction(newDeadline, 0, timerMs), LEAGUE)
botTurn(thinkMs)
ledger('bid', '{"id":"' .. commandId .. '","lot":' .. get('lot') .. ',"franchise":' .. f .. ',"amount":' .. amount .. ',"seq":' .. seq .. '}')
return answer('accepted|' .. seq)`;

/** ARGV 3: the bots' thinking pause, in ms; 4..7: minSquad, maxSquad, maxOverseas, minBase. */
export const TICK = `${PRELUDE}
local minSquad, maxSquad, maxOs, minBase = tonumber(ARGV[4]), tonumber(ARGV[5]), tonumber(ARGV[6]), tonumber(ARGV[7])
local status = get('status')
if status ~= 'RUNNING' then redis.call('ZREM', DUE, LEAGUE) redis.call('ZREM', BOTDUE, LEAGUE) return 'idle' end
local timerMs = num(get('timerMs'))
if get('between') == '1' then
  local nextAt = num(get('nextAt'))
  if NOW < nextAt then redis.call('ZADD', DUE, nextAt, LEAGUE) return 'wait' end
  -- The creator skipped (SKIP): the lots up to skipTo never open and go unsold. After Skip set
  -- they come back in the unsold round; after Skip to tournament there is none (docs/adr/0064).
  local skipTo = num(get('skipTo'))
  if skipTo > 0 then
    local from, mode = num(get('lot')) + 1, get('skipMode')
    for n = from, skipTo do
      if mode == 'set' and get('round') == '1' then redis.call('RPUSH', UNSOLD, n) end
      ledger('unsold', '{"lot":' .. n .. ',"skipped":true}')
    end
    local skipped = skipTo - from + 1
    if skipped < 0 then skipped = 0 else redis.call('HSET', S, 'lot', skipTo) end
    redis.call('HDEL', S, 'skipTo', 'skipMode')
    emit('auction.skipped', '{"mode":"' .. mode .. '","lots":' .. skipped .. '}')
  end
  local lot = num(get('lot')) + 1
  if lot > num(get('total')) and get('round') == '1' and get('accel') == '1' and redis.call('LLEN', UNSOLD) > 0 then
    -- The main sets are done: every unsold player comes up once more, in his first order.
    local again, data = redis.call('LRANGE', UNSOLD, 0, -1), {}
    local total = num(get('total'))
    for i, n in ipairs(again) do
      local lotId, accId, playerId, base, os, role, arena, summary = parseLot(redis.call('LINDEX', LOTS, tonumber(n) - 1))
      redis.call('RPUSH', LOTS, accId .. '||' .. playerId .. '|' .. base .. '|' .. os .. '|' .. role .. '|' .. arena .. '|' .. summary)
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
  local lotId, playerId, base, os, summary, arena = lotEntry(lot)
  local deadline = NOW + timerMs
  -- The next 3 lots' Arena records, so the panel never waits (P5-02).
  local preload = {}
  local total = num(get('total'))
  for k = lot + 1, math.min(lot + 3, total) do
    local _, pid, _, _, _, rec = lotEntry(k)
    preload[#preload + 1] = '{"playerId":' .. pid .. ',"arenaRecord":' .. rec .. '}'
  end
  redis.call('HSET', S, 'lot', lot, 'between', '0', 'lotId', lotId, 'player', playerId, 'base', base, 'os', os,
    'price', '0', 'leader', '0', 'deadline', fmt(deadline), 'stage', '0', 'rtm', '', 'rtmFr', '0')
  local seq = emit('lot.opened', '{"lotId":"' .. lotId .. '","player":' .. summary .. ',"deadline":' .. fmt(deadline) ..
    ',"arenaRecord":' .. arena .. ',"preload":[' .. table.concat(preload, ',') .. ']}')
  redis.call('HSET', S, 'priceSeq', seq)
  redis.call('ZADD', DUE, nextAction(deadline, 0, timerMs), LEAGUE)
  botTurn(ARGV[3])
  return 'opened'
end
local deadline, stage = num(get('deadline')), num(get('stage'))
local lotId = get('lotId')
local rtm = get('rtm') or ''
if NOW >= deadline then
  local leader, price, playerId, lot = num(get('leader')), num(get('price')), get('player'), get('lot')
  -- An RTM step ran out of time: no price named is a pass, and no answer lets the holder buy.
  if rtm == 'RAISE' then
    rtmDecided(true)
    return sell(num(get('rtmFr')), rtmNamed(), 'RTM')
  elseif rtm ~= '' then
    rtmDecided(false)
    return sell(leader, price, bought())
  end
  if leader > 0 then
    -- Released this season by another franchise with a card that could pay this price: offer the match.
    local holder = num(redis.call('HGET', FR, 'rel:' .. playerId))
    if holder > 0 and holder ~= leader and num(redis.call('HGET', FR, 'cards:' .. holder)) > 0
      and not refusal(holder, price, minSquad, maxSquad, maxOs, minBase) then
      local until_ = NOW + rtmMs()
      redis.call('HSET', S, 'rtm', 'OFFER', 'rtmFr', holder, 'deadline', fmt(until_), 'stage', '0')
      emit('rtm.offered', '{"lotId":"' .. lotId .. '","playerId":' .. playerId .. ',"franchiseId":' .. holder ..
        ',"winnerId":' .. leader .. ',"price":' .. price .. ',"deadline":' .. fmt(until_) .. '}')
      redis.call('ZADD', DUE, until_, LEAGUE)
      botTurn(ARGV[3])
      return 'rtm'
    end
    return sell(leader, price, bought())
  end
  emit('lot.unsold', '{"lotId":"' .. lotId .. '","playerId":' .. playerId .. '}')
  if get('round') == '1' then redis.call('RPUSH', UNSOLD, lot) end
  ledger('unsold', '{"lot":' .. lot .. '}')
  local nextAt = NOW + num(get('gapMs'))
  redis.call('ZREM', BOTDUE, LEAGUE)
  redis.call('HSET', S, 'between', '1', 'nextAt', fmt(nextAt))
  redis.call('ZADD', DUE, nextAt, LEAGUE)
  return 'closed'
end
-- No going once or twice during the RTM steps: each has its own timer.
if rtm ~= '' then
  redis.call('ZADD', DUE, deadline, LEAGUE)
  return 'wait'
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

/**
 * An RTM step (docs/adr/0079). KEYS 13: the command's cached answer.
 * ARGV 3..: franchise, action (use | pass | raise), amount (use: the price named, 0 = the
 * winning bid; raise: 0 = none), commandId,
 * lotId, minSquad, maxSquad, maxOverseas, minBase, answerTtl, byBot, thinkMs.
 * The holder names a price (use) or lets the winner buy (pass); the winner then pays more, once, and has
 * the player, or lets him go to the holder at the price named.
 */
export const RTM = `${PRELUDE}
local CMD = KEYS[13]
local cached = redis.call('GET', CMD)
if cached then return cached end
local f, action, amount = tonumber(ARGV[3]), ARGV[4], tonumber(ARGV[5])
local commandId, lotId = ARGV[6], ARGV[7]
local minSquad, maxSquad, maxOs, minBase, ttl = tonumber(ARGV[8]), tonumber(ARGV[9]), tonumber(ARGV[10]), tonumber(ARGV[11]), ARGV[12]
local byBot, thinkMs = ARGV[13] == '1', ARGV[14]
local function answer(r) redis.call('SET', CMD, r, 'EX', ttl) return r end
local function reject(code) return answer('rejected|' .. code) end
local status = get('status')
if status == 'PAUSED' then return reject('AUCTION_PAUSED') end
if status ~= 'RUNNING' or get('between') == '1' or get('lotId') ~= lotId then return reject('LOT_CLOSED') end
local rtm = get('rtm') or ''
if rtm == '' then return reject('RTM_NOT_ALLOWED') end
if NOW >= num(get('deadline')) then return reject('LOT_CLOSED') end
if (redis.call('SISMEMBER', BOTS, f) == 1) ~= byBot then return reject('FORBIDDEN') end
local holder, leader, price = num(get('rtmFr')), num(get('leader')), num(get('price'))
if action == 'use' or action == 'pass' then
  if f ~= holder or rtm ~= 'OFFER' then return reject('RTM_NOT_ALLOWED') end
  if action == 'pass' then
    rtmDecided(false)
    sell(leader, price, bought())
    return answer('accepted')
  end
  if amount == 0 then amount = price end
  if amount < price then return reject('NOT_NEXT_INCREMENT') end
  local refused = refusal(holder, amount, minSquad, maxSquad, maxOs, minBase)
  if refused then return reject(refused) end
  -- A winner who cannot pay even one step more is not asked: the holder buys at once.
  local asked = not refusal(leader, amount + incr(amount), minSquad, maxSquad, maxOs, minBase)
  local until_ = NOW
  if asked then until_ = NOW + rtmMs() end
  redis.call('HSET', S, 'rtm', 'RAISE', 'rtmPrice', amount, 'deadline', fmt(until_))
  local seq = emit('rtm.claimed', '{"lotId":"' .. lotId .. '","amount":' .. amount .. ',"deadline":' .. fmt(until_) .. '}')
  -- Above the winning bid, the price named is a bid of its own: the lot's price is always its highest bid.
  if amount > price then
    ledger('bid', '{"id":"' .. commandId .. '","lot":' .. get('lot') .. ',"franchise":' .. holder .. ',"amount":' .. amount .. ',"seq":' .. seq .. '}')
  end
  if not asked then
    rtmDecided(true)
    sell(holder, amount, 'RTM')
    return answer('accepted')
  end
  redis.call('ZADD', DUE, until_, LEAGUE)
  botTurn(thinkMs)
  return answer('accepted')
end
if action ~= 'raise' or f ~= leader or rtm ~= 'RAISE' then return reject('RTM_NOT_ALLOWED') end
local named = rtmNamed()
if amount == 0 then
  rtmDecided(true)
  sell(holder, named, 'RTM')
  return answer('accepted')
end
if amount < named + incr(named) then return reject('NOT_NEXT_INCREMENT') end
local refused = refusal(leader, amount, minSquad, maxSquad, maxOs, minBase)
if refused then return reject(refused) end
-- The answer is the lot's last bid, and final.
redis.call('HSET', S, 'price', amount)
local seq = emit('rtm.raised', '{"lotId":"' .. lotId .. '","franchiseId":' .. leader .. ',"amount":' .. amount .. ',"deadline":' .. fmt(NOW) .. '}')
redis.call('HSET', S, 'priceSeq', seq)
ledger('bid', '{"id":"' .. commandId .. '","lot":' .. get('lot') .. ',"franchise":' .. leader .. ',"amount":' .. amount .. ',"seq":' .. seq .. '}')
rtmDecided(false)
sell(leader, amount, bought())
return answer('accepted')`;

/**
 * ARGV 3: set | tournament. The creator skips the rest of the open lot's set, or every lot left
 * (owner decisions, 20 December 2026; docs/adr/0064). The open lot closes as usual first (sold to
 * the leader, with an RTM offer if one applies, else unsold); a running RTM step keeps its timer.
 * TICK then marks the skipped lots unsold as the next lot would open. Answers: skipping, or why
 * not: paused, closed (Skip set with no open lot), round (Skip set in the unsold round), or the
 * auction's status.
 */
export const SKIP = `${PRELUDE}
local mode = ARGV[3]
local status = get('status')
if status == 'PAUSED' then return 'paused' end
if status ~= 'RUNNING' then return status or 'none' end
local total = num(get('total'))
local to = total
if mode == 'player' then
  if get('between') == '1' then return 'closed' end
  to = num(get('lot'))
elseif mode == 'set' then
  if get('round') == '2' then return 'round' end
  if get('between') == '1' then return 'closed' end
  local lot = num(get('lot'))
  local _, _, _, _, summary = lotEntry(lot)
  local set = cjson.decode(summary).auctionSet
  to = lot
  while to < total do
    local _, _, _, _, entry = lotEntry(to + 1)
    if cjson.decode(entry).auctionSet ~= set then break end
    to = to + 1
  end
else
  -- No unsold round after Skip to tournament.
  redis.call('HSET', S, 'accel', '0')
end
-- A second skip only ever reaches further.
if num(get('skipTo')) < to or mode == 'tournament' then
  redis.call('HSET', S, 'skipTo', to, 'skipMode', mode)
end
if get('between') == '1' then
  redis.call('HSET', S, 'nextAt', fmt(NOW))
elseif (get('rtm') or '') == '' then
  redis.call('HSET', S, 'deadline', fmt(NOW))
end
redis.call('ZADD', DUE, NOW, LEAGUE)
return 'skipping'`;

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
  if (get('rtm') or '') ~= '' then
    redis.call('ZADD', DUE, at, LEAGUE)
  else
    redis.call('ZADD', DUE, nextAction(at, num(get('stage')), num(get('timerMs'))), LEAGUE)
  end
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
