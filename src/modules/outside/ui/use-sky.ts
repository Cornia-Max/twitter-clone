import { useEffect, useState } from 'react';
import { MINUTE, useNow } from '@/kernel/clock';
import { weatherAt } from '../engine/weather';
import type { WeatherNow } from '@/contracts/mirror';
import type { Spot } from '../engine/geo';

/** The real weather at a spot, asked again now and then. Undefined while loading, null when it cannot be had. */
export function useSkyAt({ lat, lon }: Spot): WeatherNow | null | undefined {
  const [weather, setWeather] = useState<WeatherNow | null>();
  const quarter = Math.floor(useNow(MINUTE) / (15 * MINUTE));
  // A tenth of a degree is the resolution of the forecast.
  const [y, x] = [Number(lat.toFixed(1)), Number(lon.toFixed(1))];
  useEffect(() => {
    let gone = false;
    void weatherAt({ lat: y, lon: x }).then((found) => !gone && setWeather(found));
    return () => void (gone = true);
  }, [y, x, quarter]);
  return weather;
}
