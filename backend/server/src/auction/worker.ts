// The auction's worker duties (worker role): move every running auction on when its next step is
// due (going once, going twice, close, next lot), give bots their turns, and copy the ledger to
// PostgreSQL. Several workers may run all three at once.
import { randomUUID } from 'node:crypto';
import { type AuctionEngine, decideBotBid, decideBotRtm, LedgerWriter } from '@arena/auction';
import { type RoleRatings, ratingsVersion, roleRatings } from '@arena/catalog';
import type { Db } from '../db/client';
import type { ValkeyClient } from '../valkey/client';

export interface WorkerOptions {
  claimIdleMs?: number;
  tickMs?: number;
  /** How often bot turns are looked for (they fall due after their 1 to 2 s pause). */
  botPollMs?: number;
  /** Called when the ledger has written an auction's last entry. */
  onFinished?: (roomId: string) => Promise<void>;
}

export class AuctionWorker {
  private running = true;
  private readonly loops: Promise<void>[];
  private roles?: RoleRatings;
  private readonly wakers = new Set<() => void>();

  private constructor(
    private readonly engine: AuctionEngine,
    private readonly db: Db,
    readonly ledger: LedgerWriter,
    o: WorkerOptions,
  ) {
    this.loops = [
      this.every(o.tickMs ?? 100, () => this.tickAll()),
      this.every(o.botPollMs ?? 50, () => this.botTurns()),
    ];
  }

  static async start(
    engine: AuctionEngine,
    valkey: ValkeyClient,
    db: Db,
    o: WorkerOptions = {},
  ): Promise<AuctionWorker> {
    const own = valkey.duplicate();
    await own.connect();
    const onFinished = o.onFinished;
    const ledger = new LedgerWriter(
      own,
      db,
      engine.ledgerKey,
      `worker-${randomUUID()}`,
      o.claimIdleMs ?? 5000,
      onFinished
        ? async (f) => (f.kind === 'finished' ? onFinished(f.room as string) : undefined)
        : undefined,
    );
    await ledger.start();
    return new AuctionWorker(engine, db, ledger, o);
  }

  private async every(ms: number, step: () => Promise<void>): Promise<void> {
    while (this.running) {
      try {
        await step();
      } catch (e) {
        if (this.running) console.error(`[auction] ${(e as Error).message}`);
      }
      // Sleep, but wake at once when stopping.
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, ms);
        this.wakers.add(() => {
          clearTimeout(t);
          resolve();
        });
      });
    }
  }

  private async tickAll(): Promise<void> {
    for (const leagueId of await this.engine.due(200)) await this.engine.tick(leagueId);
  }

  private async botTurns(): Promise<void> {
    const due = await this.engine.botTurns(200);
    if (due.length === 0) return;
    if (!this.roles) {
      const version = await ratingsVersion(this.db);
      const roles = version ? await roleRatings(this.db, version) : null;
      if (!roles) throw new Error('no approved role ratings: bots cannot value players');
      this.roles = roles;
    }
    const roles = this.roles;
    await Promise.all(
      due.map(async (leagueId) => {
        const state = await this.engine.botState(leagueId);
        if (!state) return;
        if (state.lot.rtm) {
          // An RTM step, if it is a bot's to take (P2-04).
          const r = decideBotRtm(state, roles);
          if (r)
            await this.engine.rtm(
              leagueId,
              { ...r, lotId: state.lot.lotId, commandId: randomUUID() },
              true,
            );
          return;
        }
        const d = decideBotBid(state, roles);
        if (!d) return; // no bot wants to raise: the timer runs on
        // If a person bid meanwhile this is stale and refused; their bid gave the bots a new turn.
        await this.engine.bid(
          leagueId,
          {
            franchiseId: d.franchiseId,
            amount: d.amount,
            seenSeq: state.lot.priceSeq,
            commandId: randomUUID(),
            lotId: state.lot.lotId,
          },
          true,
        );
      }),
    );
  }

  async stop(): Promise<void> {
    this.running = false;
    for (const wake of this.wakers) wake();
    await Promise.all(this.loops);
    await this.ledger.stop();
  }
}
