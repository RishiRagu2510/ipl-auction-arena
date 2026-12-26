// What goes with a problem report besides the person's words (docs/adr/0073): the page, the browser,
// and the last error this page saw. Emails and room codes are taken out of the error.
import type { ProblemRequest } from '@arena/contracts';
import { scrubText } from './errors';

let lastError: string | null = null;

/** Remembers the latest error, for a report sent afterwards. Nothing leaves the browser by itself. */
export function noteError(e: unknown): void {
  const text = e instanceof Error ? `${e.name}: ${e.message}` : typeof e === 'string' ? e : '';
  if (text) lastError = scrubText(text).slice(0, 500);
}

export function watchErrors(): void {
  window.addEventListener('error', (e) => noteError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => noteError(e.reason));
}

export function problemReport(
  message: string,
  at: { pathname: string; userAgent: string; width: number; height: number },
): ProblemRequest {
  return {
    message: message.trim(),
    page: at.pathname.slice(0, 200) || '/',
    browser: at.userAgent.slice(0, 300),
    screen: `${Math.round(at.width)}x${Math.round(at.height)}`,
    ...(lastError ? { lastError } : {}),
  };
}
