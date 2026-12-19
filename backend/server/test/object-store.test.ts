// The archive files' storage (P4-06; docs/adr/0046): a local folder until R2 is set up.
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localStore } from '../src/storage/object-store';

describe('localStore', () => {
  const dir = mkdtempSync(join(tmpdir(), 'arena-store-'));
  const store = localStore(dir);
  it('puts and gets bytes under a key, in folders it makes; a missing key is null', async () => {
    const body = new Uint8Array([31, 139, 8, 0, 1, 2, 3]);
    await store.put('leagues/abc/season-1-x.json.gz', body);
    expect(await store.get('leagues/abc/season-1-x.json.gz')).toEqual(body);
    expect(await store.get('leagues/abc/nothing.json.gz')).toBeNull();
    expect(readdirSync(join(dir, 'leagues/abc'))).toEqual(['season-1-x.json.gz']); // no .part left
  });
  it('refuses keys that would leave its folder or are not plain paths', async () => {
    for (const key of ['../x', 'a/../../x', '/etc/passwd', 'a//b', 'A B', ''])
      await expect(store.put(key, new Uint8Array([1]))).rejects.toThrow(RangeError);
  });
});
