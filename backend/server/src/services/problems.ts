// "Report a problem" (docs/adr/0073): saved for the owner's admin page, and the admins are told by
// push if they allow it. At most 5 an hour from one person.
import type { AdminProblemsResponse, ProblemRequest } from '@arena/contracts';
import { audit, closeProblem, displayNames, openProblems, saveProblem } from '@arena/identity';
import { leagueName } from '@arena/league';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { ValkeyClient } from '../valkey/client';
import type { Alert } from './alerts';

const AN_HOUR = 5;

export async function reportProblem(
  d: { db: Db; valkey: ValkeyClient; prefix: string; alert: (a: Alert) => Promise<void> },
  userId: string,
  p: ProblemRequest,
): Promise<void> {
  const key = `${d.prefix}:problems:${userId}`;
  const n = await d.valkey.incr(key);
  if (n === 1) await d.valkey.expire(key, 60 * 60);
  if (n > AN_HOUR) throw new HttpError('RATE_LIMITED');
  const problemId = await saveProblem(d.db, userId, p);
  await d.alert({ kind: 'PROBLEM', problemId, message: p.message.slice(0, 120) }).catch(() => {});
}

const LEAGUE = /^\/league\/([0-9a-f-]{36})(?:\/|$)/;

export async function problemList(db: Db): Promise<AdminProblemsResponse> {
  const open = await openProblems(db);
  const names = await displayNames(
    db,
    open.map((p) => p.userId),
  );
  const leagues = new Map<string, string | null>();
  for (const p of open) {
    const id = LEAGUE.exec(p.page)?.[1];
    if (id && !leagues.has(id)) leagues.set(id, await leagueName(db, id).catch(() => null));
  }
  return {
    problems: open.map((p) => ({
      problemId: p.id,
      userName: names.get(p.userId) ?? 'Unknown',
      leagueName: leagues.get(LEAGUE.exec(p.page)?.[1] ?? '') ?? null,
      message: p.message,
      page: p.page,
      browser: p.browser,
      screen: p.screen,
      lastError: p.lastError,
      sentAt: p.at,
    })),
  };
}

export async function finishProblem(db: Db, adminId: string, id: number): Promise<void> {
  await db.transaction(async (tx) => {
    if (!(await closeProblem(tx, id, adminId))) throw new HttpError('NOT_FOUND');
    await audit(tx, adminId, 'problem.close', String(id));
  });
}
