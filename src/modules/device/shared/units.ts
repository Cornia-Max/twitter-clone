import { player } from '@/world/player';
import { settings } from '@/world/settings';

/** Countries that measure in miles and Fahrenheit. */
const IMPERIAL = new Set(['US', 'LR', 'MM', 'BS', 'BZ', 'KY', 'PW']);

export const isImperial = (units: 'auto' | 'metric' | 'imperial', countryCode?: string): boolean =>
  units === 'imperial' || (units === 'auto' && IMPERIAL.has(countryCode ?? ''));

export function useImperial(): boolean {
  const units = settings.use((s) => s.units);
  const country = player.use((s) => s.me?.home.countryCode);
  return isImperial(units, country);
}
