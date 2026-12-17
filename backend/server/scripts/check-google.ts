// pnpm auth:check-google: confirms the Google client in .env is known to Google and whether
// its redirect URI is registered. Prints no secret. (P1-03; docs/adr/0016)
import { createAuth } from '@arena/identity';
import { authConfigFromEnv, googleRedirectUri } from '../src/config/auth';
import { openDb } from '../src/db/client';
import { migrate } from '../src/db/migrate';

process.loadEnvFile(new URL('../../../.env', import.meta.url).pathname);
const db = await openDb('pglite:memory');
await migrate(db);
const config = authConfigFromEnv(process.env, db.kyselyDialect());
if (!config.google) {
  console.log('Google is off: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set in .env');
  process.exit(1);
}
const auth = createAuth(config);
const res = await auth.api.signInSocial({
  body: { provider: 'google', callbackURL: '/' },
  asResponse: true,
});
const { url } = (await res.json()) as { url: string };
const redirect = googleRedirectUri(config.baseURL);
console.log(`Redirect URI Google must list: ${redirect}`);
console.log(
  `Sign-in link built by the server: ${new URL(url).searchParams.get('redirect_uri') === redirect ? 'uses that URI' : 'MISMATCH'}`,
);
const page = await fetch(url, { redirect: 'manual' });
const body = page.status === 200 ? await page.text() : '';
const where = page.headers.get('location') ?? '';
if (/invalid_client|OAuth client was not found/i.test(body + where))
  console.log('Google: client NOT found (check GOOGLE_CLIENT_ID)');
else if (/redirect_uri_mismatch/i.test(body + where))
  console.log('Google: client found, but the redirect URI above is NOT registered yet');
else console.log(`Google: client found and the request was accepted (HTTP ${page.status})`);
await db.close();
