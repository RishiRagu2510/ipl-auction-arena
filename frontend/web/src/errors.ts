// Error reports from players' browsers (ROADMAP P7-04; docs/adr/0058). Owner decision 20 December
// 2026: on for everyone, because they keep the game working (not analytics), and scrubbed. Sent to
// Sentry only when the build has VITE_SENTRY_DSN; loaded after the page, so it costs the first load
// nothing.
//
// What a report holds: the error, its stack, the page's path with ids replaced, the browser's
// user agent, the release. What it never holds: an IP address (sent as null, so Sentry does not
// infer one), an account, cookies, other headers, query strings, chat or form text, console logs,
// clicks, or sessions.
import type { ErrorEvent } from '@sentry/browser';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL = /[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g;
const ROOM_CODE = /\b[A-HJ-NP-Z2-9]{8}\b/g;

/** A path or message with ids, emails and room codes replaced. */
export function scrubText(s: string): string {
  return s.replace(UUID, ':id').replace(EMAIL, '[email]').replace(ROOM_CODE, '[code]');
}

/** A page address reduced to its path, ids replaced: no query string, no fragment, no host. */
export function scrubUrl(u: string): string {
  try {
    return scrubText(new URL(u, 'https://x.invalid').pathname);
  } catch {
    return '[url]';
  }
}

/** The report as sent: everything not listed above removed. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const ua = event.request?.headers?.['User-Agent'];
  const out: ErrorEvent = {
    ...event,
    user: { ip_address: null },
    request: {
      ...(event.request?.url ? { url: scrubUrl(event.request.url) } : {}),
      ...(ua ? { headers: { 'User-Agent': ua } } : {}),
    },
  };
  delete out.breadcrumbs;
  delete out.extra;
  delete out.server_name;
  delete out.tags;
  if (out.transaction) out.transaction = scrubUrl(out.transaction);
  if (out.message) out.message = scrubText(out.message);
  if (out.exception?.values)
    out.exception = {
      values: out.exception.values.map((v) => ({
        ...v,
        ...(v.value ? { value: scrubText(v.value) } : {}),
      })),
    };
  return out;
}

/** Starts error reports when the build has a DSN. */
export async function startErrorReports(): Promise<void> {
  const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
  if (!dsn) return;
  const S = await import('./error-reports-sdk');
  S.init({
    dsn,
    release: (import.meta.env.VITE_RELEASE as string | undefined) ?? 'dev',
    environment: (import.meta.env.VITE_ARENA_ENV as string | undefined) ?? import.meta.env.MODE,
    // Only what catches and groups errors: no breadcrumbs (clicks, console, requests), no
    // sessions, no culture context, no tracing or replay.
    defaultIntegrations: [
      S.functionToStringIntegration(),
      S.browserApiErrorsIntegration(),
      S.globalHandlersIntegration(),
      S.linkedErrorsIntegration(),
      S.dedupeIntegration(),
      S.httpContextIntegration(),
    ],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
    sendClientReports: false,
    maxBreadcrumbs: 0,
    beforeSend: (event) => scrubEvent(event),
  });
}
