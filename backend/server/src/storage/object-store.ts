// Where finished seasons' archive files go (README "Keeping it cheap"; ROADMAP P4-06; docs/adr/0046).
// Owner decision (19 December 2026): a small storage interface, a local folder now; an R2 adapter
// is added when hosting is set up (Phase 7). Keys are plain relative paths.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

export interface ObjectStore {
  put(key: string, body: Uint8Array): Promise<void>;
  /** The object's bytes, or null if there is none. */
  get(key: string): Promise<Uint8Array | null>;
}

const KEY = /^[a-z0-9][a-z0-9/_.-]*$/;

/** Files under one folder (ARCHIVE_DIR). A key may not leave the folder. */
export function localStore(root: string): ObjectStore {
  const base = resolve(root);
  const pathOf = (key: string) => {
    if (!KEY.test(key) || key.split('/').some((part) => part === '..' || part === ''))
      throw new RangeError(`bad object key ${JSON.stringify(key)}`);
    const p = resolve(join(base, key));
    if (!p.startsWith(base + sep)) throw new RangeError('an object key must stay inside the store');
    return p;
  };
  return {
    async put(key, body) {
      const p = pathOf(key);
      await mkdir(dirname(p), { recursive: true });
      // Write then rename: a reader never sees half a file.
      const tmp = `${p}.part`;
      await writeFile(tmp, body);
      await rename(tmp, p);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
  };
}
