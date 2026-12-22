import { bus } from '@/kernel/bus';
import { toast } from '@/os/api';
import { prefs, service } from './state';

/** Android shows its permission dialog twice; after the second refusal only the system settings help. */
export function watchStorage(): () => void {
  return bus.on('termux.askStorage', ({ id }) => {
    const { storage } = prefs.get();
    if (storage === 'ask') return service.set((s) => void (s.asksStorage = id));
    if (storage === 'denied') toast('Storage permission is denied. Allow it in the settings of the app.');
    bus.emit('termux.storageAnswer', { id, granted: storage === 'granted' });
  });
}

export function answerStorage(granted: boolean): void {
  const id = service.get().asksStorage;
  if (!id) return;
  service.set((s) => void (s.asksStorage = null));
  prefs.set((s) => {
    if (granted) s.storage = 'granted';
    else if (++s.storageRefusals >= 2) s.storage = 'denied';
  });
  bus.emit('termux.storageAnswer', { id, granted });
}
