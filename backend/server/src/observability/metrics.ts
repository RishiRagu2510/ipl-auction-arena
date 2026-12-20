// The server's metrics (ROADMAP P7-04; docs/adr/0058). OpenTelemetry, as the README's stack says:
// pushed over OTLP to Grafana Cloud when OTEL_EXPORTER_OTLP_ENDPOINT is set (with the
// OTEL_EXPORTER_OTLP_HEADERS it needs), and/or served for scraping on METRICS_PORT (local checks,
// or a Grafana Alloy agent on the host). With neither set, metrics are recorded nowhere.
//
// Names carry their unit (…_seconds) and 0/1 gauges have none, so the scrape output here and
// Grafana Cloud's OTLP translation (which adds a unit suffix when it is missing, and _ratio for
// unit "1") give the same names. The alert rules and dashboard in infra/monitoring read these names; a test checks that every
// name they use is one this file produces. Labels are low-cardinality on purpose: a route pattern
// (never a path with ids), a method, a status class, a role, a queue name. No user, league or IP.
import type { Attributes, Meter } from '@opentelemetry/api';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  type IMetricReader,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';

/** Seconds. Edges at the alert thresholds (0.3 s for bids, 0.5 s for the matchday API). */
export const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 2, 5, 10];

type ProbePoint = { name: string; value: number; attributes?: Attributes };

export interface Probe {
  /** Read once per export; each value becomes a gauge point. A failed read is skipped. */
  read(): Promise<ProbePoint[]>;
  /** The gauges it reports, declared up front (name: description, unit). */
  gauges: Record<string, { description: string; unit?: string }>;
}

export interface Metrics {
  /** One HTTP request: route pattern, method, status, seconds. */
  request(route: string, method: string, status: number, seconds: number): void;
  /** One bid command through the engine: accepted or rejected, seconds. */
  bid(outcome: 'accepted' | 'rejected' | 'error', seconds: number): void;
  /** A room socket opened (+1) or closed (-1). */
  socket(delta: 1 | -1): void;
  /** Gauges read by probes (worker role: queues, ledger, archiving). */
  addProbe(p: Probe): void;
  /** The Prometheus text, when METRICS_PORT is set (tests read it). */
  scrapeUrl: string | null;
  shutdown(): Promise<void>;
}

export interface MetricsOptions {
  roles: string[];
  env: Record<string, string | undefined>;
  /** Readiness, reported as arena_ready (1 or 0). */
  ready: () => Promise<boolean>;
  /** Tests: a reader of their own (in-memory). */
  reader?: IMetricReader;
}

const statusClass = (s: number) => `${Math.floor(s / 100)}xx`;

export async function startMetrics(o: MetricsOptions): Promise<Metrics> {
  const { env } = o;
  const readers: IMetricReader[] = o.reader ? [o.reader] : [];
  if (env.OTEL_EXPORTER_OTLP_ENDPOINT)
    readers.push(
      new PeriodicExportingMetricReader({
        // Endpoint and headers (Grafana Cloud's basic auth) come from the standard OTEL_* settings.
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis: Number(env.OTEL_METRIC_EXPORT_INTERVAL ?? 60_000),
      }),
    );
  let scrapeUrl: string | null = null;
  if (env.METRICS_PORT) {
    const port = Number(env.METRICS_PORT);
    const host = env.METRICS_HOST ?? '127.0.0.1';
    const prom = new PrometheusExporter({ port, host, preventServerStart: true });
    await prom.startServer();
    readers.push(prom);
    scrapeUrl = `http://${host}:${port}/metrics`;
  }
  const provider = new MeterProvider({
    resource: resourceFromAttributes({
      'service.name': 'arena',
      'service.namespace': 'auction-arena',
      'deployment.environment.name': env.ARENA_ENV ?? 'development',
      'service.instance.id': env.HOSTNAME ?? `${process.pid}`,
      'arena.roles': o.roles.join(','),
    }),
    readers,
  });
  const meter: Meter = provider.getMeter('arena');

  const requests = meter.createHistogram('arena.http.request.duration_seconds', {
    description: 'HTTP requests by route pattern, method and status class',
    unit: 's',
    advice: { explicitBucketBoundaries: LATENCY_BUCKETS },
  });
  const bids = meter.createHistogram('arena.bid.duration_seconds', {
    description: 'Bid commands from receipt to the engine answer',
    unit: 's',
    advice: { explicitBucketBoundaries: LATENCY_BUCKETS },
  });
  const sockets = meter.createUpDownCounter('arena.ws.connections', {
    description: 'Open room sockets',
  });
  if (o.roles.includes('ws')) sockets.add(0); // reports 0, not nothing, before the first socket

  // One point per role while the process runs; alerts fire when a role's points stop.
  const up = meter.createObservableGauge('arena.up', { description: '1 while this role runs' });
  up.addCallback((r) => {
    for (const role of o.roles) r.observe(1, { role });
  });
  const ready = meter.createObservableGauge('arena.ready', {
    description: '1 when the database and Valkey answer',
  });
  ready.addCallback(async (r) => {
    r.observe((await o.ready().catch(() => false)) ? 1 : 0);
  });

  // Probe gauges: every gauge reads from one shared result, read at most once per collection
  // (several gauges, one round of queries).
  const probes: Probe[] = [];
  const declared = new Set<string>();
  let last: { at: number; points: Promise<Map<string, ProbePoint[]>> } | null = null;
  const readAll = () => {
    if (last && Date.now() - last.at < 5_000) return last.points;
    const points = (async () => {
      const out = new Map<string, ProbePoint[]>();
      for (const p of probes)
        for (const pt of await p.read().catch(() => []))
          out.set(pt.name, [...(out.get(pt.name) ?? []), pt]);
      return out;
    })();
    last = { at: Date.now(), points };
    return points;
  };
  const addProbe = (p: Probe) => {
    probes.push(p);
    for (const [name, d] of Object.entries(p.gauges)) {
      if (declared.has(name)) continue;
      declared.add(name);
      meter.createObservableGauge(name, d).addCallback(async (r) => {
        for (const pt of (await readAll()).get(name) ?? []) r.observe(pt.value, pt.attributes);
      });
    }
  };

  return {
    request(route, method, status, seconds) {
      requests.record(seconds, {
        'http.route': route,
        'http.request.method': method,
        'http.status_class': statusClass(status),
      });
    },
    bid(outcome, seconds) {
      bids.record(seconds, { outcome });
    },
    socket(delta) {
      sockets.add(delta);
    },
    addProbe,
    scrapeUrl,
    async shutdown() {
      await provider.shutdown().catch(() => {});
    },
  };
}
