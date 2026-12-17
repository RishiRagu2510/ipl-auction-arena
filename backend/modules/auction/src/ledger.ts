// Copies the auction ledger stream into PostgreSQL (worker role; docs/adr/0020). Workers form one
// consumer group. Each entry is written with a statement that is safe to repeat, then acknowledged
// and deleted. Entries a dead worker took but never acknowledged are claimed by another worker
// once they have been idle for `claimIdleMs`, so no accepted bid is lost.
import type Valkey from 'iovalkey';
import type { SqlClient } from './sql';

export const LEDGER_GROUP = 'ledger';

type Entry = [id: string, fields: string[]];

export class LedgerWriter {
  private running = true;
  private loop?: Promise<void>;

  constructor(
    /** A connection of its own (it blocks). */
    private readonly valkey: Valkey,
    private readonly db: SqlClient,
    private readonly key: string,
    private readonly consumer: string,
    private readonly claimIdleMs = 5000,
  ) {}

  async start(): Promise<void> {
    try {
      await this.valkey.xgroup('CREATE', this.key, LEDGER_GROUP, '0', 'MKSTREAM');
    } catch (e) {
      if (!String((e as Error).message).includes('BUSYGROUP')) throw e;
    }
    this.loop = this.run();
  }

  private async run(): Promise<void> {
    let lastClaim = 0;
    while (this.running) {
      try {
        if (Date.now() - lastClaim > Math.min(this.claimIdleMs, 5000)) {
          lastClaim = Date.now();
          const [, claimed] = (await this.valkey.xautoclaim(
            this.key,
            LEDGER_GROUP,
            this.consumer,
            this.claimIdleMs,
            '0-0',
            'COUNT',
            200,
          )) as [string, Entry[]];
          await this.apply(claimed.filter((e) => e[1] !== null));
        }
        const reply = (await this.valkey.xreadgroup(
          'GROUP',
          LEDGER_GROUP,
          this.consumer,
          'COUNT',
          200,
          'BLOCK',
          300,
          'STREAMS',
          this.key,
          '>',
        )) as [string, Entry[]][] | null;
        for (const [, entries] of reply ?? []) await this.apply(entries);
      } catch (e) {
        if (!this.running) return;
        console.error(`[ledger] ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  private async apply(entries: Entry[]): Promise<void> {
    for (const [id, list] of entries) {
      const f: Record<string, string> = {};
      for (let i = 0; i < list.length; i += 2) f[list[i] as string] = list[i + 1] as string;
      await writeEntry(this.db, f);
      await this.valkey.xack(this.key, LEDGER_GROUP, id);
      await this.valkey.xdel(this.key, id);
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    this.valkey.disconnect();
    await this.loop?.catch(() => {});
  }
}

/** One ledger entry into PostgreSQL. Every statement is safe to run twice. */
export async function writeEntry(db: SqlClient, f: Record<string, string>): Promise<void> {
  const data = JSON.parse(f.data ?? '{}') as Record<string, number | string>;
  const at = Number(f.at);
  switch (f.kind) {
    case 'bid':
      await db.query(
        `INSERT INTO auction.bids (id, room_id, lot_no, franchise_id, amount, room_seq, placed_at)
         VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7::bigint / 1000.0)) ON CONFLICT (id) DO NOTHING`,
        [data.id, f.room, data.lot, data.franchise, data.amount, data.seq, at],
      );
      return;
    case 'sold':
      await db.query(
        `UPDATE auction.lots SET status = 'SOLD', franchise_id = $3, price = $4, closed_at = to_timestamp($5::bigint / 1000.0)
          WHERE room_id = $1 AND lot_no = $2 AND status = 'PENDING'`,
        [f.room, data.lot, data.franchise, data.price, at],
      );
      return;
    case 'unsold':
      await db.query(
        `UPDATE auction.lots SET status = 'UNSOLD', closed_at = to_timestamp($3::bigint / 1000.0)
          WHERE room_id = $1 AND lot_no = $2 AND status = 'PENDING'`,
        [f.room, data.lot, at],
      );
      return;
    case 'finished':
      await db.query(
        'UPDATE auction.rooms SET finished_at = to_timestamp($2::bigint / 1000.0) WHERE id = $1 AND finished_at IS NULL',
        [f.room, at],
      );
      return;
    default:
      throw new Error(`unknown ledger entry ${f.kind}`);
  }
}
