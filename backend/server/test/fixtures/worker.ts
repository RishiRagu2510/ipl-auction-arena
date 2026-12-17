// A worker process for the job tests, using the server's own pg-boss setup (openBoss,
// createQueues, startWorkers). MODE=stall takes a job and never finishes it (to be killed);
// MODE=finish completes jobs at once; MODE=slow takes 1.5 s per job (graceful stop).
import { createQueues, openBoss, startWorkers } from '../../src/jobs/queues';

const queue = process.env.QUEUE as string;
const boss = await openBoss({
  connectionString: process.env.DATABASE_URL as string,
  application: 'test-worker',
  superviseIntervalSeconds: 1,
});
await createQueues(boss, {
  [queue]: { heartbeatSeconds: 10, retryLimit: 2, retryDelay: 0, expireInSeconds: 120 },
});
await startWorkers(boss, {
  [queue]: async ([job]) => {
    console.log(`STARTED ${job?.id}`);
    if (process.env.MODE === 'stall') await new Promise(() => {});
    if (process.env.MODE === 'slow') await new Promise((r) => setTimeout(r, 1500));
    console.log(`DONE ${job?.id}`);
  },
});
process.on('SIGTERM', () => {
  boss.stop({ graceful: true, timeout: 10_000 }).then(() => {
    console.log('STOPPED');
    process.exit(0);
  });
});
console.log('READY');
