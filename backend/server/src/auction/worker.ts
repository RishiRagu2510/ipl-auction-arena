// The auction's worker duties (worker role): move every running auction on when its next step is
// due (going once, going twice, close, next lot), and copy the ledger to PostgreSQL.
import { randomUUID } from 'node:crypto';
import { type AuctionEngine, LedgerWriter } from '@arena/auction';
import type { Db } from '../db/client';
import type { ValkeyClient } from '../valkey/client';

export class AuctionWorker {
  private running = true;
  private readonly ticker: Promise<void>;
  readonly ledger: LedgerWriter;

  private constructor(
    private readonly engine: AuctionEngine,
    ledger: LedgerWriter,
    private readonly tickMs: number,
  ) {
    this.ledger = ledger;
    this.ticker = this.tick();
  }

  static async start(
    engine: AuctionEngine,
    valkey: ValkeyClient,
    db: Db,
    o: { claimIdleMs?: number; tickMs?: number } = {},
  ): Promise<AuctionWorker> {
    const own = valkey.duplicate();
    await own.connect();
    const ledger = new LedgerWriter(
      own,
      db,
      engine.ledgerKey,
      `worker-${randomUUID()}`,
      o.claimIdleMs ?? 5000,
    );
    await ledger.start();
    return new AuctionWorker(engine, ledger, o.tickMs ?? 100);
  }

  private async tick(): Promise<void> {
    while (this.running) {
      try {
        for (const leagueId of await this.engine.due(200)) await this.engine.tick(leagueId);
      } catch (e) {
        if (this.running) console.error(`[auction] ${(e as Error).message}`);
      }
      await new Promise((r) => setTimeout(r, this.tickMs));
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.ticker;
    await this.ledger.stop();
  }
}
