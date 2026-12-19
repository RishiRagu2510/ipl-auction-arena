// A finished season's archive file (README "What happens at the end of a season" 2, "Keeping it
// cheap"; ROADMAP P4-06; docs/adr/0046). Owner decisions (19 December 2026): a gzip file per
// season through the storage interface (a local folder until R2 is set up); it holds every match
// with its ball-by-ball, the tactical calls and the auction ledger; the ledger's rows stay in the
// database (it is append-only). Once the file is written and read back intact, the ball-by-ball
// leaves the database; summaries, player lines, tables and awards stay.
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { seasonLedger } from '@arena/auction';
import { saveSeasonArchive, seasonArchive, seasonInfo } from '@arena/league';
import { ENGINE_VERSION } from '@arena/sim-engine';
import { archiveContent, dropCards, seasonsWithCards, tournamentOf } from '@arena/tournament';
import type { Db } from '../db/client';
import type { ObjectStore } from '../storage/object-store';

export const ARCHIVE_FORMAT = 1;

export interface SeasonArchiveFile {
  format: number;
  leagueId: string;
  seasonId: string;
  seasonNo: number;
  engineVersion: string;
  matches: Awaited<ReturnType<typeof archiveContent>>['matches'];
  calls: Awaited<ReturnType<typeof archiveContent>>['calls'];
  ledger: { lots: unknown[]; bids: unknown[] };
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/**
 * Writes an archived season's file once, checks it, records it and drops the ball-by-ball from
 * the database. Safe to repeat: a season with a file already is left alone. False if nothing to do.
 */
export async function archiveSeasonFile(
  db: Db,
  store: ObjectStore,
  seasonId: string,
): Promise<boolean> {
  const info = await seasonInfo(db, seasonId);
  if (info?.status !== 'ARCHIVED') return false;
  if (await seasonArchive(db, seasonId)) return false;
  const tournamentId = await tournamentOf(db, seasonId);
  if (!tournamentId) return false;
  const content = await archiveContent(db, tournamentId);
  const file: SeasonArchiveFile = {
    format: ARCHIVE_FORMAT,
    leagueId: info.leagueId,
    seasonId,
    seasonNo: info.seasonNo,
    engineVersion: ENGINE_VERSION,
    ...content,
    ledger: await seasonLedger(db, seasonId),
  };
  const body = gzipSync(Buffer.from(JSON.stringify(file)));
  const key = `leagues/${info.leagueId}/season-${info.seasonNo}-${seasonId}.json.gz`;
  await store.put(key, body);
  // Read it back before anything leaves the database.
  const back = await store.get(key);
  if (!back || sha(back) !== sha(body)) throw new Error(`archive ${key} did not read back intact`);
  await db.transaction(async (tx) => {
    if (
      !(await saveSeasonArchive(tx, seasonId, {
        objectKey: key,
        bytes: body.length,
        sha256: sha(body),
        engineVersion: ENGINE_VERSION,
      }))
    )
      return;
    await dropCards(tx, tournamentId);
  });
  return true;
}

/** A season's archive file, checked against its recorded SHA-256. */
export async function readSeasonArchive(
  db: Db,
  store: ObjectStore,
  seasonId: string,
): Promise<SeasonArchiveFile | null> {
  const a = await seasonArchive(db, seasonId);
  if (!a) return null;
  const body = await store.get(a.objectKey);
  if (!body) throw new Error(`archive ${a.objectKey} is missing`);
  if (sha(body) !== a.sha256) throw new Error(`archive ${a.objectKey} does not match its checksum`);
  return JSON.parse(gunzipSync(body).toString('utf8')) as SeasonArchiveFile;
}

/** The sweep: every archived season whose ball-by-ball is still in the database. */
export async function archiveDueSeasons(db: Db, store: ObjectStore): Promise<number> {
  let n = 0;
  for (const id of await seasonsWithCards(db)) if (await archiveSeasonFile(db, store, id)) n++;
  return n;
}
