// pnpm server [--role=http|ws|worker|all] (ROADMAP P1-05). Stops gracefully on SIGTERM or SIGINT.
import { startServer } from './app';
import { loadDotEnv, parseRoles, serverSettings } from './config/env';

loadDotEnv();
const settings = serverSettings(process.env, parseRoles(process.argv.slice(2)));
const running = await startServer(settings);
console.log(`[arena] ${settings.roles.join(', ')} listening on ${running.url}`);

let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    console.log(`[arena] ${signal}: stopping gracefully`);
    const force = setTimeout(() => {
      console.error('[arena] did not stop within 35 s; exiting');
      process.exit(1);
    }, 35_000);
    force.unref();
    running.stop().then(
      () => process.exit(0),
      (e) => {
        console.error(e);
        process.exit(1);
      },
    );
  });
}
