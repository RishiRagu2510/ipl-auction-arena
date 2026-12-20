// League chat (README "Chat", P1-13; docs/adr/0026). Each league has one text chat in its room:
// up to 300 characters, one message per second per person (enforced in Valkey by the gateway),
// filtered words masked, a Report button, creator mutes, and 30 days of keeping.
// Reads and writes league tables only; names come from the identity module (in the server).
import type { ReportCategory } from '@arena/contracts';
import { AllProfanity } from 'allprofanity';
import { EXTRA_BLOCKED_WORDS, MILD_ALLOWED_WORDS, REVIEWED_NAME_WORDS } from './chat-names';
import { LeagueError } from './leagues';
import type { SqlClient } from './sql';

export const CHAT = {
  maxLength: 300,
  /** Messages per person per second. */
  perSecond: 1,
  keepDays: 30,
  /** Messages per history page. */
  page: 50,
} as const;

/** The languages masked (allprofanity 2.4.0): English, Hindi (Devanagari and Roman), and three more Indian languages. */
export const CHAT_FILTER_LANGUAGES = ['english', 'hindi', 'bengali', 'tamil', 'telugu'];

export interface ChatFilter {
  /** The text with each filtered word replaced by asterisks of the same length. */
  mask(text: string): string;
  /** True when a name (display or league) holds a word the filter would mask (P7-06). */
  refuses(name: string): boolean;
}

/**
 * The chat filter. `names` are real player and team names (from the catalog): none of their words
 * is ever masked, nor any word in the reviewed list.
 */
export function createChatFilter(names: readonly string[]): ChatFilter {
  const allow = new Set([...REVIEWED_NAME_WORDS, ...MILD_ALLOWED_WORDS]);
  for (const name of names)
    for (const word of name.toLowerCase().split(/[^\p{L}\p{M}']+/u)) if (word) allow.add(word);
  const filter = new AllProfanity({
    languages: CHAT_FILTER_LANGUAGES,
    whitelistWords: [...allow],
    silent: true,
  });
  filter.add([...EXTRA_BLOCKED_WORDS]);
  // A masked Devanagari word can leave a vowel sign behind (गांडू became ****ू): mask it too.
  const mask = (text: string) =>
    filter.clean(text).replace(/\*(\p{M}+)/gu, (_, m: string) => '*'.repeat(1 + m.length));
  return { mask, refuses: (name) => mask(name) !== name };
}

/** Removes leading and trailing space; null when nothing is left or it is too long. */
export function chatBody(raw: string): string | null {
  const body = raw.trim();
  return body.length === 0 || [...body].length > CHAT.maxLength ? null : body;
}

export interface StoredMessage {
  messageId: number;
  userId: string | null;
  franchiseId: number | null;
  body: string;
  sentAt: number;
}

export async function saveMessage(
  db: SqlClient,
  m: { leagueId: string; userId: string; franchiseId: number; body: string },
): Promise<StoredMessage> {
  const { rows } = await db.query<{ id: string; created_at: Date }>(
    `INSERT INTO league.chat_messages (league_id, user_id, franchise_id, body) VALUES ($1, $2, $3, $4)
     RETURNING id, created_at`,
    [m.leagueId, m.userId, m.franchiseId, m.body],
  );
  const r = rows[0] as { id: string; created_at: Date };
  return {
    messageId: Number(r.id),
    userId: m.userId,
    franchiseId: m.franchiseId,
    body: m.body,
    sentAt: r.created_at.getTime(),
  };
}

/**
 * The newest page of messages before `before` (all if absent), oldest first, leaving out hidden
 * ones and those this viewer reported.
 */
export async function chatHistory(
  db: SqlClient,
  leagueId: string,
  viewerId: string,
  before?: number,
): Promise<{ messages: StoredMessage[]; more: boolean }> {
  const { rows } = await db.query<{
    id: string;
    user_id: string | null;
    franchise_id: number | null;
    body: string;
    created_at: Date;
  }>(
    `SELECT m.id, m.user_id, m.franchise_id, m.body, m.created_at
       FROM league.chat_messages m
      WHERE m.league_id = $1 AND NOT m.hidden AND ($3::bigint IS NULL OR m.id < $3)
        AND m.created_at > now() - make_interval(days => $5)
        AND NOT EXISTS (SELECT 1 FROM league.chat_reports r WHERE r.message_id = m.id AND r.reporter_id = $2)
      ORDER BY m.id DESC LIMIT $4`,
    [leagueId, viewerId, before ?? null, CHAT.page + 1, CHAT.keepDays],
  );
  const more = rows.length > CHAT.page;
  return {
    more,
    messages: rows
      .slice(0, CHAT.page)
      .reverse()
      .map((r) => ({
        messageId: Number(r.id),
        userId: r.user_id,
        franchiseId: r.franchise_id,
        body: r.body,
        sentAt: r.created_at.getTime(),
      })),
  };
}

/** The member's current mute: until (epoch ms, or null for "until unmuted"), or null if not muted. */
export async function activeMute(
  db: SqlClient,
  leagueId: string,
  userId: string,
): Promise<{ until: number | null } | null> {
  const { rows } = await db.query<{ forever: boolean; until: Date | null }>(
    `SELECT muted_until = 'infinity' AS forever,
            CASE WHEN muted_until = 'infinity' THEN NULL ELSE muted_until END AS until
       FROM league.chat_mutes WHERE league_id = $1 AND user_id = $2 AND muted_until > now()`,
    [leagueId, userId],
  );
  const r = rows[0];
  return r ? { until: r.forever || !r.until ? null : r.until.getTime() } : null;
}

async function requireCreator(db: SqlClient, creatorId: string, leagueId: string) {
  const { rows } = await db.query<{ owner_id: string }>(
    'SELECT owner_id FROM league.leagues WHERE id = $1',
    [leagueId],
  );
  if (!rows[0]) throw new LeagueError('NOT_FOUND');
  if (rows[0].owner_id !== creatorId) throw new LeagueError('NOT_CREATOR');
}

async function isMember(db: SqlClient, leagueId: string, userId: string) {
  const { rows } = await db.query(
    'SELECT 1 FROM league.league_franchises WHERE league_id = $1 AND owner_user_id = $2',
    [leagueId, userId],
  );
  return rows.length > 0;
}

/** Creator: mutes a member for `minutes`, or until unmuted (null). Returns the end (null = none). */
export async function muteMember(
  db: SqlClient,
  creatorId: string,
  leagueId: string,
  userId: string,
  minutes: number | null,
): Promise<{ until: number | null }> {
  await requireCreator(db, creatorId, leagueId);
  if (userId === creatorId) throw new LeagueError('FORBIDDEN');
  if (!(await isMember(db, leagueId, userId))) throw new LeagueError('NOT_A_MEMBER');
  const { rows } = await db.query<{ until: Date | null }>(
    `INSERT INTO league.chat_mutes (league_id, user_id, muted_until, muted_by)
     VALUES ($1, $2, CASE WHEN $3::int IS NULL THEN 'infinity'::timestamptz ELSE now() + make_interval(mins => $3::int) END, $4)
     ON CONFLICT (league_id, user_id) DO UPDATE
       SET muted_until = EXCLUDED.muted_until, muted_by = EXCLUDED.muted_by, created_at = now()
     RETURNING CASE WHEN muted_until = 'infinity' THEN NULL ELSE muted_until END AS until`,
    [leagueId, userId, minutes, creatorId],
  );
  const until = rows[0]?.until ?? null;
  return { until: until ? until.getTime() : null };
}

/** Creator: ends a member's mute. True if there was one. */
export async function unmuteMember(
  db: SqlClient,
  creatorId: string,
  leagueId: string,
  userId: string,
): Promise<boolean> {
  await requireCreator(db, creatorId, leagueId);
  const { rows } = await db.query(
    'DELETE FROM league.chat_mutes WHERE league_id = $1 AND user_id = $2 AND muted_until > now() RETURNING 1',
    [leagueId, userId],
  );
  return rows.length > 0;
}

/** Creator: the mutes in force. */
export async function activeMutes(
  db: SqlClient,
  creatorId: string,
  leagueId: string,
): Promise<{ userId: string; until: number | null }[]> {
  await requireCreator(db, creatorId, leagueId);
  const { rows } = await db.query<{ user_id: string; until: Date | null }>(
    `SELECT user_id, CASE WHEN muted_until = 'infinity' THEN NULL ELSE muted_until END AS until
       FROM league.chat_mutes WHERE league_id = $1 AND muted_until > now() ORDER BY created_at`,
    [leagueId],
  );
  return rows.map((r) => ({ userId: r.user_id, until: r.until ? r.until.getTime() : null }));
}

/**
 * A member reports a message in their league with a reason and an optional note. Reporting the
 * same message again changes nothing. A person cannot report their own message.
 */
export async function reportMessage(
  db: SqlClient,
  reporterId: string,
  messageId: number,
  category: ReportCategory,
  note: string,
): Promise<void> {
  const { rows } = await db.query<{ league_id: string; user_id: string | null }>(
    'SELECT league_id, user_id FROM league.chat_messages WHERE id = $1 AND NOT hidden',
    [messageId],
  );
  const m = rows[0];
  if (!m) throw new LeagueError('NOT_FOUND');
  if (!(await isMember(db, m.league_id, reporterId))) throw new LeagueError('NOT_A_MEMBER');
  if (m.user_id === reporterId) throw new LeagueError('FORBIDDEN');
  await db.query(
    `INSERT INTO league.chat_reports (message_id, reporter_id, category, reason) VALUES ($1, $2, $3, $4)
     ON CONFLICT (message_id, reporter_id) DO NOTHING`,
    [messageId, reporterId, category, note],
  );
}

/** Hides a message for everyone (admin; P1-14 adds the page). Returns its league, or null. */
export async function hideMessage(db: SqlClient, messageId: number): Promise<string | null> {
  const { rows } = await db.query<{ league_id: string }>(
    'UPDATE league.chat_messages SET hidden = true WHERE id = $1 AND NOT hidden RETURNING league_id',
    [messageId],
  );
  return rows[0]?.league_id ?? null;
}

/** Deletes messages older than 30 days (daily job). Returns how many went. */
export async function purgeOldChat(db: SqlClient): Promise<number> {
  const { rows } = await db.query(
    'DELETE FROM league.chat_messages WHERE created_at < now() - make_interval(days => $1) RETURNING 1',
    [CHAT.keepDays],
  );
  return rows.length;
}

export interface OpenReport {
  messageId: number;
  leagueId: string;
  leagueName: string;
  body: string;
  sentAt: number;
  senderId: string | null;
  reports: { category: ReportCategory; note: string; reporterId: string | null; at: number }[];
}

/** The admin queue: messages with open reports, oldest report first (P1-14). */
export async function openReports(db: SqlClient, limit = 100): Promise<OpenReport[]> {
  const { rows } = await db.query<{
    message_id: string;
    league_id: string;
    league_name: string;
    body: string;
    sent_at: Date;
    sender_id: string | null;
    category: ReportCategory;
    reason: string;
    reporter_id: string | null;
    reported_at: Date;
  }>(
    `SELECT m.id AS message_id, m.league_id, l.name AS league_name, m.body, m.created_at AS sent_at,
            m.user_id AS sender_id, r.category, r.reason, r.reporter_id, r.created_at AS reported_at
       FROM league.chat_reports r
       JOIN league.chat_messages m ON m.id = r.message_id
       JOIN league.leagues l ON l.id = m.league_id
      WHERE r.status = 'OPEN' AND NOT m.hidden
        AND m.id IN (SELECT message_id FROM league.chat_reports WHERE status = 'OPEN'
                      GROUP BY message_id ORDER BY min(created_at) LIMIT $1)
      ORDER BY r.created_at`,
    [limit],
  );
  const byMessage = new Map<number, OpenReport>();
  for (const r of rows) {
    const id = Number(r.message_id);
    const entry = byMessage.get(id) ?? {
      messageId: id,
      leagueId: r.league_id,
      leagueName: r.league_name,
      body: r.body,
      sentAt: r.sent_at.getTime(),
      senderId: r.sender_id,
      reports: [],
    };
    entry.reports.push({
      category: r.category,
      note: r.reason,
      reporterId: r.reporter_id,
      at: r.reported_at.getTime(),
    });
    byMessage.set(id, entry);
  }
  return [...byMessage.values()];
}

/**
 * Closes a message's open reports as ACTIONED (it was hidden) or DISMISSED (it stays; still
 * hidden for whoever reported it). Throws NOT_FOUND when nothing is open.
 */
export async function closeReports(
  db: SqlClient,
  messageId: number,
  status: 'ACTIONED' | 'DISMISSED',
  adminId: string,
): Promise<number> {
  const { rows } = await db.query(
    `UPDATE league.chat_reports SET status = $2, handled_by = $3
      WHERE message_id = $1 AND status = 'OPEN' RETURNING 1`,
    [messageId, status, adminId],
  );
  if (!rows.length) throw new LeagueError('NOT_FOUND');
  return rows.length;
}
