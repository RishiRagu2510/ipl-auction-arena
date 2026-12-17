// The app's job handlers (worker role).
import type { Db } from '../db/client';
import type { Handlers } from './queues';

export function appHandlers(db: Db): Handlers {
  return {
    'identity.cleanup': async () => {
      await db.query('DELETE FROM identity.sessions WHERE expires_at < now()');
      await db.query('DELETE FROM identity.verifications WHERE expires_at < now()');
    },
  };
}
