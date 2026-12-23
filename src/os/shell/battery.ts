import { useEffect, useState } from 'react';
import { MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { os } from '@/os/api';
import type {} from '@/contracts/crime';

interface BatteryManager extends EventTarget {
  level: number;
  charging: boolean;
}
export interface Battery {
  /** 0..1 */
  level: number;
  charging: boolean;
}

/** The battery of the player's own device, or null when the browser does not tell. */
export function useBattery(): Battery | null {
  const [battery, setBattery] = useState<Battery | null>(null);

  useEffect(() => {
    const read = (navigator as { getBattery?: () => Promise<BatteryManager> }).getBattery;
    if (!read) return;
    let source: BatteryManager | undefined;
    let gone = false;
    const update = (): void => {
      if (source) setBattery({ level: source.level, charging: source.charging });
    };
    void read
      .call(navigator)
      .then((manager) => {
        if (gone) return;
        source = manager;
        update();
        source.addEventListener('levelchange', update);
        source.addEventListener('chargingchange', update);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      source?.removeEventListener('levelchange', update);
      source?.removeEventListener('chargingchange', update);
    };
  }, []);

  const { cut } = os.use((s) => ({ cut: s.cut }));
  // Without power at home the phone in this world runs down, however the player's own device is doing.
  useNow(MINUTE);
  const left = tryService('crime')?.phone(battery?.level ?? 1);
  return left === undefined ? battery : { level: left, charging: !cut.includes('electricity') };
}
