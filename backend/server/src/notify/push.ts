// Web push (README "Scheduled sessions and reminders"; P3-03; docs/adr/0039) with web-push 4 and
// VAPID keys from .env (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT). Without the keys,
// push is off. A subscription the push service reports gone (404 or 410) is forgotten.
import { type PushSubscription, sendNotification, setVapidDetails } from 'web-push';

type Env = Record<string, string | undefined>;

export interface PushPayload {
  title: string;
  body: string;
  /** The page to open when the notification is clicked. */
  url: string;
}

export interface PushSender {
  publicKey: string;
  /** 'gone': the browser unsubscribed or the subscription expired; forget it. */
  send(s: PushSubscription, p: PushPayload, ttlSeconds?: number): Promise<'sent' | 'gone'>;
}

export function pushFromEnv(env: Env): PushSender | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey && !privateKey) return null;
  if (!publicKey || !privateKey || !subject)
    throw new Error('Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT together');
  if (!/^(mailto:|https:\/\/)/.test(subject))
    throw new Error('VAPID_SUBJECT must be a mailto: address or an https URL');
  setVapidDetails(subject, publicKey, privateKey);
  return {
    publicKey,
    async send(s, p, ttlSeconds = 15 * 60) {
      try {
        await sendNotification(s, JSON.stringify(p), { TTL: ttlSeconds, urgency: 'high' });
        return 'sent';
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) return 'gone';
        throw e;
      }
    },
  };
}
