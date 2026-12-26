// Notifications on this browser (P3-03; docs/adr/0039, 0072): whether they are on, turning them on
// or off, and the league page's one-tap offer.
import { Alert, Button, Card } from '@arena/ui';
import { BellRing } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from './client';
import { useConfig, useMe } from './queries';
import { urlBase64ToBytes } from './sessions/time';

export function usePushDevice() {
  const config = useConfig();
  const key = config.data?.pushPublicKey ?? null;
  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  const [device, setDevice] = useState<'unknown' | 'on' | 'off' | 'blocked'>('unknown');
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!supported) return;
    if (Notification.permission === 'denied') {
      setDevice('blocked');
      return;
    }
    void navigator.serviceWorker.ready
      .then((r) => r.pushManager.getSubscription())
      .then((sub) => setDevice(sub ? 'on' : 'off'))
      .catch(() => setDevice('off'));
  }, [supported]);
  const turnOn = async () => {
    if (!key) return;
    setProblem(null);
    try {
      if ((await Notification.requestPermission()) !== 'granted') {
        setDevice('blocked');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToBytes(key),
      });
      await api.subscribePush(sub.toJSON() as Parameters<typeof api.subscribePush>[0]);
      setDevice('on');
    } catch {
      setProblem('This browser could not turn on notifications.');
    }
  };
  const turnOff = async () => {
    setProblem(null);
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) {
      await api.unsubscribePush(sub.endpoint).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
    setDevice('off');
  };
  return { key, supported, device, problem, turnOn, turnOff };
}

/** Offered on the league page while notifications could be on here and are not. */
export function AlertsOffer() {
  const me = useMe();
  const { key, supported, device, problem, turnOn } = usePushDevice();
  if (!key || !supported || device !== 'off' || !me.data?.notifications.pushReminders) return null;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3" data-testid="alerts-offer">
        <BellRing size={22} className="text-gold-400" aria-hidden="true" />
        <p className="min-w-0 flex-1 basis-56 text-sm">
          Get a notification when the auction starts or your match is ready.
        </p>
        <Button variant="secondary" onClick={turnOn}>
          Turn on alerts
        </Button>
      </div>
      {problem ? (
        <div className="mt-3">
          <Alert tone="error">{problem}</Alert>
        </div>
      ) : null}
    </Card>
  );
}
