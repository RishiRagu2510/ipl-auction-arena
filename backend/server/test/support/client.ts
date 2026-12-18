// A small test client: HTTP calls with a session cookie, email-code sign-in, and a WebSocket with
// a message queue. Accounts are throwaway ones on the reserved example.test domain.
import { PROTOCOL_VERSION } from '@arena/contracts';
import WebSocket from 'ws';

export const ORIGIN = { origin: 'http://localhost:3000' };

export function httpClient(base: string, inbox: Map<string, string>) {
  async function call(method: string, path: string, cookie?: string, body?: unknown) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...ORIGIN,
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, res };
  }
  async function signIn(email: string): Promise<string> {
    await call('POST', '/api/auth/email-otp/send-verification-otp', undefined, {
      email,
      type: 'sign-in',
    });
    for (let i = 0; i < 100 && !inbox.has(email); i++) await new Promise((r) => setTimeout(r, 10));
    const r = await call('POST', '/api/auth/sign-in/email-otp', undefined, {
      email,
      otp: inbox.get(email),
    });
    inbox.delete(email);
    if (r.status !== 200) throw new Error(`sign-in failed: ${r.status}`);
    return (
      r.res.headers.getSetCookie().find((c) => c.startsWith('better-auth.session_token=')) ?? ''
    ).split(';')[0] as string;
  }
  async function player(email: string, name: string): Promise<string> {
    const cookie = await signIn(email);
    const r = await call('PUT', '/api/me/profile', cookie, {
      displayName: name,
      ageConfirmed: true,
      termsVersion: '0.1',
    });
    if (r.status !== 204) throw new Error(`profile failed: ${r.status}`);
    return cookie;
  }
  return { call, signIn, player };
}

export type Msg = { v: number; seq: number; type: string; payload: Record<string, unknown> };

export interface Socket {
  ws: WebSocket;
  /** The next message, waiting up to `ms`. */
  next(ms?: number): Promise<Msg>;
  /** Waits for a message of this type, skipping others. */
  nextOf(type: string, ms?: number): Promise<Msg>;
  closed: Promise<number>;
  send(type: string, payload: object): void;
  received: Msg[];
}

export function openSocket(wsBase: string, cookie?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws`, {
      headers: { ...ORIGIN, ...(cookie ? { cookie } : {}) },
    });
    const queue: Msg[] = [];
    const received: Msg[] = [];
    const waiting: ((m: Msg) => void)[] = [];
    ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as Msg;
      received.push(m);
      const w = waiting.shift();
      if (w) w(m);
      else queue.push(m);
    });
    const closed = new Promise<number>((r) => ws.on('close', (code) => r(code)));
    const next = (ms = 5000) =>
      new Promise<Msg>((res, rej) => {
        const m = queue.shift();
        if (m) return res(m);
        const t = setTimeout(() => rej(new Error('no message in time')), ms);
        waiting.push((x) => {
          clearTimeout(t);
          res(x);
        });
      });
    const nextOf = async (type: string, ms = 5000) => {
      const until = Date.now() + ms;
      for (;;) {
        const m = await next(Math.max(1, until - Date.now()));
        if (m.type === type) return m;
      }
    };
    const send = (type: string, payload: object) =>
      ws.send(
        JSON.stringify({ v: PROTOCOL_VERSION, commandId: crypto.randomUUID(), type, payload }),
      );
    ws.on('open', () => resolve({ ws, next, nextOf, closed, send, received }));
    ws.on('error', reject);
  });
}
