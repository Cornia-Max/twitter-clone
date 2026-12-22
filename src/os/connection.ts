import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { deliverHeld, setReach } from '@/world/comms';
import { os } from './api';
import type { Unsubscribe } from '@/contracts/common';

/* What the phone hangs on: the router at home and the mobile line. Both are somebody's bill, and both need electricity. */

type Lines = Pick<ReturnType<typeof os.get>, 'quick' | 'cut'>;

/**
 * - `off`   switched off by hand
 * - `gone`  no router to be found: the power is out
 * - `dead`  connected to a router that has no internet
 */
export const wifiState = ({ quick, cut }: Lines): 'off' | 'gone' | 'dead' | 'on' => {
  if (!quick.wifi) return 'off';
  if (cut.includes('electricity')) return 'gone';
  return cut.includes('internet') ? 'dead' : 'on';
};

export const hasMobile = ({ quick, cut }: Lines): boolean => !quick.airplane && !cut.includes('mobile');

/** Airplane mode cuts the connection unless Wi-Fi was switched back on, as on a real phone. */
export const isOnline = (lines: Lines = os.get()): boolean => wifiState(lines) === 'on' || hasMobile(lines);

/** Apps that notify from the phone itself. Everything else comes over a line. */
const OWN = [
  'calculator',
  'calendar',
  'camera',
  'clock',
  'files',
  'notes',
  'outside',
  'photos',
  'settings',
  'terminal'
];

const reaches = (appId: string): boolean =>
  OWN.includes(appId) || (appId === 'messages' || appId === 'phone' ? hasMobile(os.get()) : isOnline());

setReach(reaches);

/** Unpaid bills and storms reach the phone, and what was sent to it meanwhile comes when it is connected again. */
export function followSupply(): Unsubscribe {
  const look = (): void => {
    const cut = tryService('local')?.cutOff() ?? [];
    if (cut.join() !== os.get().cut.join()) os.set((s) => void (s.cut = cut));
  };
  look();
  deliverHeld();
  const stops = [
    bus.on('local.supply', look),
    os.subscribe((now, before) => {
      if (now.quick !== before.quick || now.cut !== before.cut) deliverHeld();
    })
  ];
  return () => stops.forEach((stop) => stop());
}
