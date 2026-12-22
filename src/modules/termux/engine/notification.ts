import { bus } from '@/kernel/bus';
import { dismissNotifications, notifications, notify } from '@/world/comms';
import { APP, exitApp } from './sessions';
import { service } from './state';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** A button on a notification was pressed. */
    'notification.action': { appId: string; action: string };
  }
}

const GROUP = 'termux-service';

/** The foreground service's notification: there as long as a session or the wake lock is. */
function show(): void {
  const { sessions, wakeLock } = service.get();
  dismissNotifications((n) => n.appId === APP && n.group === GROUP);
  if (!sessions.length && !wakeLock) return;
  const count = `${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'}`;
  const notification = {
    appId: APP,
    title: 'Termux',
    body: `${count}${wakeLock ? ' (wake lock held)' : ''}`,
    group: GROUP,
    silent: true,
    /** For a shade that knows ongoing notifications and their buttons. */
    ongoing: true,
    actions: [
      { id: 'exit', label: 'Exit' },
      { id: 'wakelock', label: wakeLock ? 'Release wakelock' : 'Acquire wakelock' }
    ]
  };
  notify(notification);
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
  /** An app that keeps running cannot be swiped away: tapped or dismissed, its notification comes back. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  const keep = (): void => {
    clearTimeout(timer);
    const { sessions, wakeLock } = service.get();
    if (!sessions.length && !wakeLock) return;
    if (!notifications.get().items.some((n) => n.appId === APP && n.group === GROUP))
      timer = setTimeout(show, 300);
  };
  const stop = [
    service.subscribe(update),
    notifications.subscribe(keep),
    bus.on('termux.wakeLock', ({ on }) => setWakeLock(on)),
    bus.on('notification.action', ({ appId, action }) => {
      if (appId !== APP) return;
      if (action === 'exit') exitApp();
      if (action === 'wakelock') setWakeLock(!service.get().wakeLock);
    })
  ];
  return () => stop.forEach((off) => off());
}
