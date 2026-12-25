// Sign-in through Better Auth's routes (/api/auth): an emailed 6-digit code, or Google.

const UNREACHABLE = 'The game server is not reachable right now. Please try again in a moment.';
export function createAuthClient(o: { base?: string; fetch?: typeof fetch } = {}) {
  const base = o.base ?? '';
  const doFetch = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const post = async (path: string, body: unknown) => {
    let res: Response;
    try {
      res = await doFetch(`${base}/api/auth${path}`, {
        method: 'POST',
        credentials: base ? 'include' : 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error(UNREACHABLE);
    }
    // 502 to 504: a proxy in front of the server could not reach it.
    if (res.status >= 502 && res.status <= 504) throw new Error(UNREACHABLE);
    const json = (await res.json().catch(() => null)) as {
      code?: string;
      message?: string;
      url?: string;
    } | null;
    return { ok: res.ok, status: res.status, json };
  };
  return {
    /** Emails a sign-in code (in development the server prints it). */
    async sendCode(email: string): Promise<void> {
      const r = await post('/email-otp/send-verification-otp', { email, type: 'sign-in' });
      if (!r.ok)
        throw new Error(
          r.status === 429
            ? 'Too many codes asked for. Please wait a little.'
            : 'Could not send a code to that address. Please check it.',
        );
    },
    async verifyCode(email: string, code: string): Promise<void> {
      const r = await post('/sign-in/email-otp', { email, otp: code });
      if (!r.ok && r.json?.code === 'BANNED') throw new Error('This account has been banned.');
      if (!r.ok) throw new Error('That code is wrong or has expired. Ask for a new one if needed.');
    },
    /** Starts Google sign-in: returns the address to send the browser to. */
    async googleUrl(callbackURL: string): Promise<string> {
      const r = await post('/sign-in/social', { provider: 'google', callbackURL });
      if (!r.ok || !r.json?.url) throw new Error('Google sign-in is not available right now.');
      return r.json.url;
    },
    async signOut(): Promise<void> {
      await post('/sign-out', {});
    },
  };
}
export type AuthClient = ReturnType<typeof createAuthClient>;
