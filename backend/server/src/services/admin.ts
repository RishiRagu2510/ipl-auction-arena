// Admin actions across modules (P1-14; docs/adr/0027). Each change and its audit row are written
// in one transaction, so there is never a change without its record (or a record without its change).

import type { AuctionEngine } from '@arena/auction';
import { applyImport, hidePlayer, renamePlayer, restorePlayer } from '@arena/catalog';
import { audit, banUser, unbanUser } from '@arena/identity';
import { closeReports, hideMessage, onAccountBanned } from '@arena/league';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { ValkeyClient } from '../valkey/client';
import type { RoomEvents } from '../ws/room-events';

export interface AdminDeps {
  db: Db;
  admins: Set<string>;
  engine: AuctionEngine;
  events: RoomEvents;
  valkey: ValkeyClient;
  prefix: string;
}

/** The Valkey channel the WebSocket servers listen on to close a banned account's connections. */
export const kickChannel = (prefix: string) => `${prefix}:kick-user`;

export async function banAccount(d: AdminDeps, adminId: string, userId: string, reason: string) {
  const vacated = await d.db.transaction(async (tx) => {
    await banUser(tx, d.admins, adminId, userId, reason);
    const left = await onAccountBanned(tx, userId);
    await audit(tx, adminId, 'user.ban', userId, { reason, franchises: left });
    return left;
  });
  // After the commit: bots take the franchises at the next lot, and live connections close.
  for (const v of vacated) await d.engine.handover(v.leagueId, v.franchiseId, 'bot');
  await d.valkey.publish(kickChannel(d.prefix), userId);
}

export async function unbanAccount(d: AdminDeps, adminId: string, userId: string) {
  await d.db.transaction(async (tx) => {
    if (!(await unbanUser(tx, userId))) throw new HttpError('NOT_FOUND');
    await audit(tx, adminId, 'user.unban', userId);
  });
}

/** Hide: gone for everyone, and its open reports are closed as actioned. */
export async function hideReported(d: AdminDeps, adminId: string, messageId: number) {
  const leagueId = await d.db.transaction(async (tx) => {
    const reports = await closeReports(tx, messageId, 'ACTIONED', adminId);
    const league = await hideMessage(tx, messageId);
    await audit(tx, adminId, 'report.hide', String(messageId), { reports, leagueId: league });
    return league;
  });
  if (leagueId) await d.events.publish(leagueId, 'chat.deleted', { messageId });
}

/** Dismiss: the message stays (still hidden for whoever reported it). */
export async function dismissReported(d: AdminDeps, adminId: string, messageId: number) {
  await d.db.transaction(async (tx) => {
    const reports = await closeReports(tx, messageId, 'DISMISSED', adminId);
    await audit(tx, adminId, 'report.dismiss', String(messageId), { reports });
  });
}

export async function changePlayer(
  d: AdminDeps,
  adminId: string,
  playerId: number,
  change: { kind: 'hide' } | { kind: 'rename'; name: string } | { kind: 'restore' },
) {
  await d.db.transaction(async (tx) => {
    const real =
      change.kind === 'hide'
        ? await hidePlayer(tx, playerId)
        : change.kind === 'rename'
          ? await renamePlayer(tx, playerId, change.name)
          : await restorePlayer(tx, playerId);
    await audit(tx, adminId, `player.${change.kind}`, String(playerId), {
      name: real,
      ...(change.kind === 'rename' ? { shownAs: change.name } : {}),
    });
  });
}

export async function applyUpload(d: AdminDeps, adminId: string, importId: string) {
  await d.db.transaction(async (tx) => {
    const plan = await applyImport(tx, importId);
    await audit(tx, adminId, 'import.apply', importId, {
      kind: plan.kind,
      rows: plan.rows,
      added: plan.added.length,
      changed: plan.changed.length,
      notListed: plan.notListed.map((p) => p.playerId),
    });
  });
}
