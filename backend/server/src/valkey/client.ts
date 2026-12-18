// The Valkey connection (README "Cache, locks, streams"). VALKEY_URL, default the local Docker one.
import Valkey from 'iovalkey';

export type ValkeyClient = Valkey;

export async function openValkey(
  url = process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
): Promise<ValkeyClient> {
  const client = new Valkey(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
  });
  try {
    await client.connect();
    await client.ping();
  } catch (e) {
    client.disconnect();
    throw new Error(
      `Valkey is not reachable at ${new URL(url).host}. Start it with: docker compose -f infra/compose/dev.yml up -d valkey (${(e as Error).message})`,
    );
  }
  return client;
}
