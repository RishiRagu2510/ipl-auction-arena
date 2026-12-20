# Monitoring: dashboards, alerts and error reports (ROADMAP P7-04)

Why it is built this way: `docs/adr/0058-monitoring.md`. Owner decisions (20 December 2026):
- built now; the accounts are made when the server exists;
- alerts by email;
- browser error reports on for everyone, scrubbed;
- four groups of alerts: down, slow, stuck work, backups.

Everything is **off until configured**. With nothing set, the game records nothing and sends nothing.

| Piece | Where it runs | Sends to |
| --- | --- | --- |
| Game metrics: requests, bids, sockets, roles up and ready, the bid ledger, job queues, WAL archiving | the server (`backend/server/src/observability`) | Grafana Cloud, over OTLP |
| Host metrics (disk) and the nightly backup's last success | Grafana Alloy on each host (`alloy/config.alloy`) | Grafana Cloud |
| Logs (Pino JSON from the containers) | Grafana Alloy | Grafana Cloud Logs |
| Browser errors, scrubbed | players' browsers (`frontend/web/src/errors.ts`) | Sentry |
| Alert rules, with tests | `alerts/arena.rules.yml` (checked in CI) | imported into Grafana Cloud |
| Dashboard | `dashboards/arena-overview.json` (built by `dashboards/build.py`) | imported into Grafana Cloud |

## Set up (once the server exists)

### 1. Grafana Cloud (free tier)

1. Create a free account and a stack at grafana.com. Pick a region near the server (Singapore or Mumbai).
2. **Game metrics.** Open *Connections → OpenTelemetry (OTLP)* and create a token. Put the endpoint and the header it shows in the server's `.env`:

   ```
   OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp-gateway-<region>.grafana.net/otlp
   OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic <the value it shows>
   ARENA_ENV=production
   ```

   Restart the server. Within two minutes, *Explore* shows `arena_up`.
3. **Grafana Alloy** on each host, for disk, the backup file and logs:
   - Install Alloy (Grafana's packages for Debian/Ubuntu) and copy `alloy/config.alloy` to `/etc/alloy/config.alloy`.
   - Give Alloy these settings (in `/etc/default/alloy`), from *Connections → Hosted Prometheus metrics* and *Hosted logs*:

     ```
     GRAFANA_CLOUD_PROMETHEUS_URL=...   GRAFANA_CLOUD_PROMETHEUS_USER=...
     GRAFANA_CLOUD_LOKI_URL=...         GRAFANA_CLOUD_LOKI_USER=...
     GRAFANA_CLOUD_TOKEN=...            (an access policy token with metrics:write and logs:write)
     ```
   - Make the backup file's folder: `sudo mkdir -p /var/lib/alloy/textfile`. Let the backup job write to it (on the database host, mount it into the PostgreSQL container and set `BACKUP_METRICS_FILE` in `infra/backup/backup.env`).
   - Add the `alloy` user to the `docker` group, so it can read container logs.
4. **The dashboard.** *Dashboards → New → Import*, upload `dashboards/arena-overview.json`, and pick the stack's Prometheus data source.
5. **The alerts:**
   - Under *Alerting → Contact points*, add an **email** contact point with your address, and make it the default in *Notification policies*.
   - Then load the rules. Either use *Alerting → Alert rules → Import* with `alerts/arena.rules.yml` (into Grafana-managed rules), or run:

     ```bash
     mimirtool rules load alerts/arena.rules.yml --address=<Prometheus URL without /api/prom/push> --id=<user> --key=<token>
     ```

   - Test it: stop the worker process for 3 minutes. An "ArenaRoleDown" email should arrive. Start it again.

### 2. Sentry (free Developer plan)

1. Create an account and a **Browser JavaScript** project.
2. In the project's settings, under *Security & Privacy*:
   - turn on **Prevent Storing of IP Addresses**;
   - turn on **Data Scrubber** and **Use Default Scrubbers**.

   The game already sends no IP address, account, cookies or chat. These settings are a second lock.
3. Build the web app with the project's DSN in the environment:

   ```bash
   VITE_SENTRY_DSN=https://...@....ingest.sentry.io/... VITE_RELEASE=$(git rev-parse --short HEAD) VITE_ARENA_ENV=production pnpm --filter @arena/web build
   ```

   Without the DSN, the build contains no Sentry code at all.
4. Optional, for readable stack traces: upload the build's source maps with `sentry-cli sourcemaps upload` at deploy. Afterwards, do not serve the `.map` files.

## What each alert means and what to do

| Alert | Fires when | First thing to check |
| --- | --- | --- |
| ArenaRoleDown | a role (http, ws, worker) sent nothing for 2 min | `docker compose ps`, then that role's logs |
| ArenaNotReady | a process cannot reach PostgreSQL or Valkey for 2 min | `/readyz` says which; the database or Valkey host |
| ArenaErrorRate | over 2% of requests fail for 5 min (with at least 6 a minute) | the logs at level error; the slowest routes panel |
| ArenaBidsSlow | bid replies p95 over 300 ms for 10 min | Valkey latency and CPU; the open sockets panel |
| ArenaMatchdayApiSlow | matchday screens p95 over 500 ms for 10 min | PostgreSQL load; P7-01's notes (`docs/adr/0055`) |
| ArenaBidsNotSaved | an accepted bid has waited over 60 s to reach PostgreSQL | the worker role's logs; PostgreSQL |
| ArenaJobsStuck | a background job due over 5 min has not started | the worker role; the `jobs` schema |
| ArenaJobsFailing | a job failed in the last 15 min | the worker logs for that queue |
| ArenaWalArchiveFailing / ArenaWalArchiveStale | database changes are not reaching the backups | `SELECT * FROM pg_stat_archiver;` and `infra/backup/README.md` |
| ArenaBackupMissing | no full backup for 26 h | `/var/log/arena-backup.log` and the cron line |
| ArenaDiskFilling | a disk is over 85% full for 10 min | old backups (retention), logs, the archive folder |

## Changing alerts or the dashboard

- Edit `alerts/arena.rules.yml` and its tests, then run `promtool test rules alerts/arena.rules.test.yml` (CI runs it too).
- Edit the panels in `dashboards/build.py`, then run `python3 dashboards/build.py` from this folder.
- `backend/server/test/metrics.test.ts` checks that every metric name used here is one the server really produces.
