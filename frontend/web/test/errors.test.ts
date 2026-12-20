// Browser error reports are scrubbed before they leave (P7-04; owner decision 20 December 2026).
import type { ErrorEvent } from '@sentry/browser';
import { describe, expect, it } from 'vitest';
import { scrubEvent, scrubText, scrubUrl } from '../src/errors';

const id = '3f2b8c1e-7d4a-4f6b-9c2d-1a2b3c4d5e6f';

describe('error reports', () => {
  it('keep a page path only, with ids replaced', () => {
    expect(scrubUrl(`https://arena.example/league/${id}/room?code=ABCD2345#chat`)).toBe(
      '/league/:id/room',
    );
  });

  it('replace emails, ids and room codes in messages', () => {
    expect(scrubText(`no seat for asha@example.test in ${id}, code HY8KV3FM`)).toBe(
      'no seat for [email] in :id, code [code]',
    );
  });

  it('send no IP address, account, cookies, headers but the browser, or breadcrumbs', () => {
    const event = {
      type: undefined,
      message: `failed for ravi@example.test`,
      user: { id: 'u1', email: 'ravi@example.test', ip_address: '203.0.113.9' },
      request: {
        url: `https://arena.example/league/${id}/history?season=2`,
        headers: { 'User-Agent': 'Mozilla/5.0 Test', Cookie: 'session=secret', Referer: 'x' },
        cookies: { session: 'secret' },
        query_string: 'season=2',
      },
      breadcrumbs: [{ category: 'ui.input', message: 'typed in chat' }],
      extra: { draft: 'hello' },
      tags: { league: id },
      server_name: 'laptop',
      transaction: `/league/${id}/room`,
      exception: { values: [{ type: 'Error', value: `lot ${id} missing` }] },
    } as unknown as ErrorEvent;
    const out = scrubEvent(event);
    expect(out.user).toEqual({ ip_address: null });
    expect(out.request).toEqual({
      url: '/league/:id/history',
      headers: { 'User-Agent': 'Mozilla/5.0 Test' },
    });
    expect(out.breadcrumbs).toBeUndefined();
    expect(out.extra).toBeUndefined();
    expect(out.tags).toBeUndefined();
    expect(out.server_name).toBeUndefined();
    expect(out.transaction).toBe('/league/:id/room');
    expect(out.message).toBe('failed for [email]');
    expect(out.exception?.values?.[0]?.value).toBe('lot :id missing');
    expect(JSON.stringify(out)).not.toMatch(/secret|ravi|203\.0\.113|hello|typed in chat/);
  });
});
