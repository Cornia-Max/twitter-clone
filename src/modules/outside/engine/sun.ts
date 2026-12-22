import type { Ms } from '@/contracts/common';

const RAD = Math.PI / 180;

/**
 * Where the sun stands, in degrees: azimuth clockwise from north, altitude above the horizon. The low-precision formulas
 * of the Astronomical Almanac, good to about a hundredth of a degree.
 */
export function sunPosition(at: Ms, lat: number, lon: number): { azimuth: number; altitude: number } {
  const days = at / 86_400_000 - 10_957.5; // since noon UTC on 1 January 2000
  const anomaly = (357.529 + 0.98560028 * days) * RAD;
  const longitude =
    (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = (23.439 - 0.00000036 * days) * RAD;
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const sidereal = (280.46061837 + 360.98564736629 * days + lon) * RAD;
  const hour = sidereal - ascension;
  const altitude = Math.asin(
    Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(hour)
  );
  const azimuth = Math.atan2(
    -Math.sin(hour),
    Math.tan(declination) * Math.cos(lat * RAD) - Math.sin(lat * RAD) * Math.cos(hour)
  );
  return { azimuth: (azimuth / RAD + 360) % 360, altitude: altitude / RAD };
}

/** 0 deep night .. 1 full day, with the length of a real twilight in between. */
export const daylight = (altitude: number): number => Math.min(1, Math.max(0, (altitude + 8) / 14));

export const isDark = (altitude: number): boolean => altitude < -4;
