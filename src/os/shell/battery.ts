import { useEffect, useState } from 'react';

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

  return battery;
}
