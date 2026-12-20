// pnpm share (docs/share.md; docs/adr/0062): the pieces that decide what runs, tested without
// starting anything.
import { describe, expect, it } from 'vitest';
import { googleRedirect, problems, serverEnv, tunnelUrl } from '../src/plan';

const SMTP = {
  SMTP_URL: 'smtps://someone%40gmail.com:abcdabcdabcdabcd@smtp.gmail.com:465',
  EMAIL_FROM: 'Auction Arena <someone@gmail.com>',
};

describe('tunnelUrl', () => {
  it("finds the link in cloudflared's banner", () => {
    expect(
      tunnelUrl(
        '2026-12-20T10:00:00Z INF |  https://seasonal-deck-organisms-sf.trycloudflare.com          |',
      ),
    ).toBe('https://seasonal-deck-organisms-sf.trycloudflare.com');
  });
  it('ignores every other line, including Cloudflare’s own addresses', () => {
    expect(tunnelUrl('INF Requesting new quick Tunnel on trycloudflare.com...')).toBeNull();
    expect(
      tunnelUrl('INF Thank you for trying Cloudflare Tunnel. https://developers.cloudflare.com/x'),
    ).toBeNull();
    expect(tunnelUrl('https://api.trycloudflare.com/tunnel')).toBeNull();
  });
});

describe('problems', () => {
  it('none when email sending is set up', () => {
    expect(problems(SMTP)).toEqual([]);
  });
  it('asks for the Gmail settings when they are missing', () => {
    expect(problems({})).toEqual([
      'SMTP_URL is not set in .env: friends get their sign-in code by email (docs/share.md, step 2).',
      'EMAIL_FROM is not set in .env (docs/share.md, step 2).',
    ]);
    expect(problems({ ...SMTP, SMTP_URL: 'https://smtp.gmail.com' })[0]).toMatch(/smtps:/);
  });
  it('refuses the fast development clocks, so friends play at the real speed', () => {
    expect(problems({ ...SMTP, DEV_AUCTION_TIMER_MS: '3000', DEV_SPIKE: '1' })).toEqual([
      'Remove DEV_AUCTION_TIMER_MS, DEV_SPIKE from .env (or your shell) first: they are for development only.',
    ]);
  });
});

describe('serverEnv', () => {
  it('runs the server as production at the link, behind the tunnel', () => {
    expect(serverEnv('https://a-b-c.trycloudflare.com')).toEqual({
      NODE_ENV: 'production',
      AUTH_URL: 'https://a-b-c.trycloudflare.com',
      WEB_ORIGIN: 'https://a-b-c.trycloudflare.com',
      TRUST_PROXY: 'true',
      HOST: '127.0.0.1',
      PORT: '3000',
    });
  });
});

describe('googleRedirect (owner decision: Google sign-in on, the address added each start)', () => {
  it('is the address to add in Google Cloud Console, when Google is set up in .env', () => {
    expect(
      googleRedirect('https://a-b-c.trycloudflare.com', {
        GOOGLE_CLIENT_ID: 'x.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 's',
      }),
    ).toBe('https://a-b-c.trycloudflare.com/api/auth/callback/google');
  });
  it('is nothing when Google is not set up (email codes only)', () => {
    expect(googleRedirect('https://a-b-c.trycloudflare.com', {})).toBeNull();
    expect(
      googleRedirect('https://a-b-c.trycloudflare.com', {
        GOOGLE_CLIENT_ID: ' ',
        GOOGLE_CLIENT_SECRET: 's',
      }),
    ).toBeNull();
  });
});
