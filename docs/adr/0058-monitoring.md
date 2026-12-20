# ADR 0058: Dashboards, alerts and error reports

- Status: built; accounts and import wait for a server
- Date: 20 December 2026
- Task: P7-04

## Owner decisions (20 December 2026)

1. **Build now, accounts later.** Everything is configured by settings and is off while they are empty. The Grafana Cloud and Sentry accounts are made when the server exists (`infra/monitoring/README.md`).
2. **Alerts by email.**
3. **Browser error reports on for everyone, scrubbed.** They keep the game working, so they are not analytics. The privacy policy draft gets a line for the lawyer.
4. **Four groups of alerts at launch:**

| Group | Alerts |
| --- | --- |
| Down or erroring | a role silent for 2 min; not ready for 2 min; over 2% server errors for 5 min |
| Slow | bid replies p95 over 300 ms for 10 min; matchday screens p95 over 500 ms for 10 min |
| Stuck work | an accepted bid unsaved for over 60 s; a job due over 5 min and not started; a job failed |
| Backups | WAL archiving failing or stale; no full backup in 26 h; a disk over 85% full |

## What was built

**The server's metrics** (`backend/server/src/observability/`) use the README's tool, OpenTelemetry:

- **Where they go.** They are pushed over OTLP to Grafana Cloud when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. They are served on `METRICS_PORT` for local checks or a scraper. With neither set, nothing is recorded anywhere.
- **What every role reports:** `arena_up{role}`, `arena_ready`, HTTP request durations by route pattern, method and status class, bid durations by outcome, and open room sockets.
- **What the worker role also reads, once a minute** (`probes.ts`):
  - the age of the oldest unsaved bid-ledger entry (the first entry of the ledger stream);
  - per queue, the oldest due job and the jobs failed in the last 15 minutes (from the `jobs` schema);
  - WAL archiving: on or off, failing, and age since the last archived file or since start (`pg_stat_archiver`).
- **Labels stay low-cardinality and anonymous.** They are a route pattern (never a path with ids), a method, a status class, a role, a queue or an outcome. A test checks that no label holds an id, an email or an IP address.
- **Names carry their unit** (`…_seconds`), and 0/1 gauges have none. The local scrape and Grafana Cloud's OTLP translation then produce the same names: the translation adds a missing unit suffix, and `_ratio` for unit "1".
- **Latency buckets have edges at the alert thresholds** (0.3 s and 0.5 s), set on each instrument. The test found that a wildcard view was silently not applied: the default buckets were in milliseconds, so the alerts could never have fired correctly.

**The host** (`infra/monitoring/alloy/config.alloy`, checked with Alloy v1.23.0) runs Grafana Alloy for what the game cannot see:

- disk space (node exporter);
- the nightly backup's last success: `backup.sh` now writes a textfile metric, and the restore drill checks it is written;
- the containers' Pino logs, sent to Grafana Cloud Logs.

**Browser error reports** (`frontend/web/src/errors.ts`) use Sentry 11.28.0:

- **When it loads.** It loads after the page, and only when the build has `VITE_SENTRY_DSN`. Without the DSN, the build contains no Sentry code. With it, a 32 KB gzipped chunk loads on demand.
- **What it uses.** Only the integrations that catch and group errors. There are no breadcrumbs, console capture, sessions, tracing or replay.
- **What a report keeps:** the error, the stack, the page path with ids, emails and room codes replaced, the user agent and the release.
- **What a report drops:** the IP address (sent as `null` so Sentry does not infer one), the account, cookies, other headers, query strings, extra data and tags.
- **Tests and a second lock.** The scrubbing is a pure function with tests. The README asks for Sentry's own "prevent storing IP addresses" and default scrubbers too.

**Alert rules** (`infra/monitoring/alerts/arena.rules.yml`) are in Prometheus format, with promtool unit tests for every alert, firing and quiet. CI downloads promtool 3.17.0 (checksum checked) and runs them. The tests found two real mistakes, now fixed:

- "not ready for 2 minutes" fired after one bad minute;
- the stale-archive message showed the wrong number.

**The dashboard** (`infra/monitoring/dashboards/arena-overview.json`, built by `build.py`) has four rows: is it up, is it fast, is work moving, are we backed up. Every query was checked with promtool.

**Name check.** `backend/server/test/metrics.test.ts` checks that every metric name in the rules and the dashboard is produced by the server or, for `arena_backup_*`, by `backup.sh`.

## Differences from the README

- **No distributed tracing yet.** The README lists "OpenTelemetry to Grafana Cloud … Tracing". Metrics, logs and error reports cover the four alert groups. Tracing needs the server to start under an instrumentation loader, and adds cost on every request. I propose adding it only if a slow path cannot be explained from the metrics, and changing the README row to say so.
- **Sentry is for browser errors only**, as the README's row says. Server errors go to the logs, and to the error-rate alert.

## Consequences

- **Free-tier limits.** Grafana Cloud Free keeps metrics and logs 14 days and allows 10,000 active series (December 2026). One server process produces about 2,000 to 3,000 series (routes × status classes × 16 histogram series). Several processes at Stage 2 multiply that, so plan the paid tier or fewer buckets then.
- The rules can be imported into Grafana-managed alerting or loaded with mimirtool. Email delivery comes from Grafana Cloud's own contact point.
- A new screen or route needs nothing extra: it is timed by its route pattern automatically. A new background queue reports in the job gauges automatically (from `QUEUES`).
