// The backup and restore drill (ROADMAP P7-02; owner decisions 20 December 2026; docs/adr/0056).
// A PostgreSQL cluster of the drill's own, set up as production is (continuous WAL archiving with
// WAL-G, encrypted, to a local folder standing in for R2), and the real infra/backup scripts:
// 1. full backups (backup.sh) at the start, after 30 s and after 60 s, keeping 2 (retention);
// 2. auctions and matchdays are played on the full server stack;
// 3. disaster at 120 s: PostgreSQL is killed and its data folder deleted, every server process
//    killed, Valkey killed and its data deleted (a whole machine lost);
// 4. restore.sh brings PostgreSQL back from the backups, a new server stack starts with an empty
//    Valkey, the auction creators press Start (the auction is rebuilt from PostgreSQL) and the
//    matchdays carry on.
// Pass: at most 5 minutes of data lost (every bid and result older than that is back), the game
// serving again within 1 hour, retention kept 2 full backups, nothing readable in the backup
// files, the auctions sell again, and every season finishes and is archived.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { makeLeagues } from '../accounts';
import { type Stack, startStack } from '../stack';
import { verifyLedger } from '../verify';
import { bidLikePeople, closeAll, enterAll, sleep, startAuctions } from './common';
import { prepareMatchdays, resumeMatchdays, verifySeasons } from './matchdays';

const SCRIPTS = fileURLToPath(new URL('../../../../infra/backup/', import.meta.url));
const PORT = 55440;

interface Opts {
  run: string;
  auctionLeagues: number;
  matchLeagues: number;
  valkeyBin: string;
  codes: string;
  prepareDatabase: (url: string) => Promise<void>;
}

export async function restoreDrill(o: Opts) {
  const pgBin = process.env.RESTORE_PG_BIN;
  const walgBin = process.env.WALG_BIN;
  const runAs = process.env.RESTORE_PG_USER; // run PostgreSQL as this OS user (it refuses root)
  if (!pgBin || !walgBin)
    throw new Error('set RESTORE_PG_BIN (PostgreSQL bin folder) and WALG_BIN');
  const root = mkdtempSync(join(tmpdir(), 'arena-restore-'));
  chmodSync(root, 0o777);
  const dataDir = join(root, 'data');
  // The scripts installed where the database's user can run them (production: /opt/arena/backup).
  const scripts = join(root, 'scripts');
  mkdirSync(scripts);
  for (const f of ['walg.sh', 'backup.sh', 'restore.sh']) {
    copyFileSync(join(SCRIPTS, f), join(scripts, f));
    chmodSync(join(scripts, f), 0o755);
  }
  const storage = join(root, 'walg');
  mkdirSync(storage, { mode: 0o777 }); // WAL-G writes into an existing folder
  chmodSync(storage, 0o777);
  const keyFile = join(root, 'walg.key');
  writeFileSync(keyFile, randomBytes(32), { mode: 0o444 });
  // The drill's backup.env next to the scripts, as in production, pointing at the drill's cluster,
  // folder and WAL-G program.
  const envFile = join(scripts, 'backup.env');
  writeFileSync(
    envFile,
    [
      `WALG_BIN=${walgBin}`,
      `WALG_FILE_PREFIX=${storage}`,
      `WALG_LIBSODIUM_KEY_PATH=${keyFile}`,
      'WALG_LIBSODIUM_KEY_TRANSFORM=none',
      `PGHOST=${root}`,
      `PGPORT=${PORT}`,
      'PGUSER=arena',
      'PGDATABASE=postgres',
      `PGDATA=${dataDir}`,
      'BACKUP_RETAIN_FULL=2',
      `BACKUP_METRICS_FILE=${join(root, 'arena_backup.prom')}`,
    ].join('\n'),
  );
  const sh = (cmd: string, extraEnv: Record<string, string> = {}) => {
    const env = Object.entries({
      PG_BIN: pgBin,
      // Some PostgreSQL bundles have no client programs: psql from the PATH then.
      PSQL: process.env.RESTORE_PSQL ?? `${pgBin}/psql`,
      ...extraEnv,
    })
      .map(([k, v]) => `${k}='${v}'`)
      .join(' ');
    const full = `${env} ${cmd}`;
    return execFileSync(
      runAs ? 'su' : 'bash',
      runAs ? [runAs, '-s', '/bin/bash', '-c', full] : ['-c', full],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
  };
  const pgCtl = (args: string) =>
    sh(
      `${pgBin}/pg_ctl -D ${dataDir} -l ${root}/pg.log -o "-p ${PORT} -k ${root} -c listen_addresses=127.0.0.1" ${args}`,
    );

  // 1. The cluster, as production: continuous archiving to the backup storage.
  sh(`${pgBin}/initdb -D ${dataDir} -U arena -A trust >/dev/null`);
  writeFileSync(
    join(dataDir, 'postgresql.auto.conf'),
    `${readFileSync(join(SCRIPTS, 'postgresql.backup.conf'), 'utf8').replace('/opt/arena/backup/walg.sh', join(scripts, 'walg.sh'))}\n`,
    { flag: 'a' },
  );
  pgCtl('-w start');
  const admin = new pg.Client({ connectionString: `postgres://arena@127.0.0.1:${PORT}/postgres` });
  await admin.connect();
  await admin.query('CREATE DATABASE arena');
  await admin.end();
  const databaseUrl = `postgres://arena@127.0.0.1:${PORT}/arena`;
  await o.prepareDatabase(databaseUrl);
  const backups: string[] = [];
  const backup = () => backups.push(sh(`${scripts}/backup.sh`));
  backup();

  // 2. Play.
  const stackOpts = {
    databaseUrl,
    valkeyUrl: '',
    wsCount: 2,
    workerCount: 1,
    basePort: 4100,
    codes: o.codes,
    extraEnv: { DEV_LINEUP_MS: '15000', DEV_READY_MS: '10000', DEV_CALL_MS: '1000' },
    ownValkey: { bin: o.valkeyBin, port: 56390 },
  };
  let stack: Stack = await startStack(stackOpts);
  const leagues = await makeLeagues(stack.http.url, o.codes, o.run, o.auctionLeagues);
  const m = await prepareMatchdays(stack, o.matchLeagues, o.run);
  let runs = await enterAll(stack, leagues);
  bidLikePeople(runs);
  await startAuctions(runs);
  await m.start();
  await sleep(30_000);
  backup();
  await sleep(30_000);
  backup();
  await sleep(60_000);

  // The state just before the disaster: every bid and result, with when it was stored.
  const snapshot = async () => {
    const db = new pg.Client({ connectionString: databaseUrl });
    await db.connect();
    try {
      const bids = await db.query<{ k: string; at: Date }>(
        `SELECT room_id || ':' || room_seq AS k, placed_at AS at FROM auction.bids`,
      );
      const results = await db.query<{ k: string; at: Date }>(
        `SELECT tournament_id || ':' || match_no AS k, played_at AS at FROM tournament.results`,
      );
      return [...bids.rows, ...results.rows].map((r) => ({ k: r.k, at: r.at.getTime() }));
    } finally {
      await db.end();
    }
  };
  const before = await snapshot();
  const soldBefore = runs.reduce((n, r) => n + (r.clients[0]?.sold.size ?? 0), 0);

  // 3. Disaster: the whole machine is lost.
  const disasterAt = Date.now();
  closeAll(runs);
  for (const p of [stack.http, ...stack.ws, ...stack.workers]) p.child.kill('SIGKILL');
  await stack.valkey?.crash();
  if (stack.valkey) rmSync(stack.valkey.dir, { recursive: true, force: true });
  pgCtl('-m immediate stop'); // as a crash: no clean shutdown
  rmSync(dataDir, { recursive: true, force: true });
  await sleep(2_000);

  // 4. Restore, then the game again.
  const t0 = Date.now();
  const restoreLog = sh(`${scripts}/restore.sh`, {
    PG_CTL_OPTS: `-p ${PORT} -k ${root} -c listen_addresses=127.0.0.1`,
    RESTORE_LOG: `${root}/restore.log`,
  });
  const restoredAt = Date.now();
  // A new machine runs the same configuration: the same signing secret keeps everyone signed in.
  stack = await startStack({
    ...stackOpts,
    extraEnv: { ...stackOpts.extraEnv, AUTH_SECRET: stack.env.AUTH_SECRET as string },
  });
  const servingAt = Date.now();
  const after = new Set((await snapshot()).map((r) => r.k));
  const missing = before.filter((r) => !after.has(r.k));
  const lostSeconds = missing.length
    ? (disasterAt - Math.min(...missing.map((r) => r.at))) / 1000
    : 0;

  // The auctions: members come back, each creator presses Start, the auction is rebuilt.
  runs = await enterAll(stack, leagues);
  bidLikePeople(runs);
  await startAuctions(runs);
  await sleep(45_000);
  const soldAfterRestore = runs.reduce((n, r) => n + (r.clients[0]?.sold.size ?? 0), 0);
  // The matchdays: their owners' pages reconnect (a new run of owners), the seasons go on.
  const m2 = await resumeMatchdays(stack, m.leagues);
  await m2.start();
  const done = await m2.waitDone(20 * 60_000);
  closeAll(runs);
  const ledger = await verifyLedger(databaseUrl, runs, 120_000);
  const seasons = await verifySeasons(databaseUrl, m.leagues);
  await m2.finish();
  await stack.stop();

  // Nothing readable in the backup storage: a player name and a table name, in plain text.
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(storage);
  const plain = files.filter((f) => {
    if (f.endsWith('.json')) return false; // WAL-G's own backup metadata (sizes, LSNs)
    const b = readFileSync(f);
    return b.includes('Agarwal') || b.includes('league_player_season_stats');
  });
  const list = sh(`${join(scripts, 'walg.sh')} backup-list`)
    .trim()
    .split('\n')
    .slice(1);
  // The backup alert's input (P7-04): backup.sh recorded when its last full backup finished.
  const metricsFile = join(root, 'arena_backup.prom');
  const lastBackup = Number(
    /arena_backup_last_success_timestamp_seconds (\d+)/.exec(
      existsSync(metricsFile) ? readFileSync(metricsFile, 'utf8') : '',
    )?.[1] ?? 0,
  );
  pgCtl('-m fast stop');
  return {
    scenario: 'restore',
    backupsTaken: backups.length,
    backupsKept: list.length,
    storageFiles: files.length,
    lostSeconds,
    missingRows: missing.length,
    rowsBefore: before.length,
    restoreSeconds: (restoredAt - t0) / 1000,
    servingSeconds: (servingAt - t0) / 1000,
    soldBefore,
    soldAfterRestore,
    ledger,
    seasons,
    restoreLog: restoreLog.trim().split('\n').slice(-3),
    checks: {
      'restored to within 5 minutes of the loss': lostSeconds <= 300,
      'serving again within 1 hour': (servingAt - t0) / 1000 <= 3600,
      'retention kept 2 full backups': list.length === 2,
      'backup.sh recorded its last success for monitoring':
        lastBackup > 0 && Date.now() / 1000 - lastBackup < 3600,
      'nothing readable in the backups': plain.length === 0,
      'auctions sell again after the restore': soldAfterRestore > 0,
      'every bid announced after the restore stored':
        ledger.problems.length === 0 && ledger.stored === ledger.placed,
      'every season finished and archived': done && seasons.problems.length === 0,
    },
  };
}
