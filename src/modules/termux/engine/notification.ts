import { bus } from '@/kernel/bus';
import { dismissNotifications, notify } from '@/world/comms';
import { APP, exitApp } from './sessions';
import { service } from './state';

const GROUP = 'termux-service';

/** The foreground service's notification: there as long as a session or the wake lock is. */
function show(): void {
  const { sessions, wakeLock } = service.get();
  dismissNotifications((n) => n.appId === APP && n.group === GROUP);
  if (!sessions.length && !wakeLock) return;
  const count = `${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'}`;
  notify({
    appId: APP,
    title: 'Termux',
    body: `${count}${wakeLock ? ' (wake lock held)' : ''}`,
    group: GROUP,
    silent: true,
    ongoing: true,
    actions: [
      { id: 'exit', label: 'Exit' },
      { id: 'wakelock', label: wakeLock ? 'Release wakelock' : 'Acquire wakelock' }
    ]
  });
}

export function setWakeLock(on: boolean): void {
  service.set((s) => void (s.wakeLock = on));
}

export function watchNotification(): () => void {
  let shown = '';
  const update = (): void => {
    const { sessions, wakeLock } = service.get();
    const state = `${sessions.length} ${wakeLock}`;
    if (state === shown) return;
    shown = state;
    show();
  };
  update();
  const stop = [
    service.subscribe(update),
    bus.on('termux.wakeLock', ({ on }) => setWakeLock(on)),
    bus.on('notification.action', ({ item, action }) => {
      if (item.appId !== APP) return;
      if (action === 'exit') exitApp();
      if (action === 'wakelock') setWakeLock(!service.get().wakeLock);
    })
  ];
  return () => stop.forEach((off) => off());
}
