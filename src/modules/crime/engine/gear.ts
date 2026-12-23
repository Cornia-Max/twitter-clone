import type { Gear, GearKind } from '@/contracts/crime';

const number = (match: RegExpMatchArray | null): number | undefined =>
  match ? Number(match[1].replace(/,/g, '')) : undefined;

/** What a thing from a shop can do for a home, read off its title as a buyer would. */
export function gearOf(title: string): Pick<Gear, 'kind' | 'wh' | 'watts' | 'view'>[] {
  const is = (pattern: RegExp): boolean => pattern.test(title);
  const watts = number(title.match(/([\d,]{3,6})\s?w(?:atts?)?\b(?!h)/i));
  const wh = number(title.match(/([\d,]{3,6})\s?wh\b/i));
  if (is(/dummy|fake camera|sticker|webcam|mount for|case for|replacement|cable for/i)) return [];
  if (is(/deadbolt|smart lock|security door|strike plate|cylinder lock/i)) return [{ kind: 'lock' }];
  if (
    is(/\bcam(era)?s?\b/i) &&
    is(/security|outdoor|indoor|doorbell|floodlight|surveillance|nest|ring|wyze|eufy|arlo/i)
  )
    return [
      { kind: 'camera', view: is(/indoor/i) && !is(/outdoor/i) ? 'room' : 'door' },
      ...(is(/floodlight/i) ? [{ kind: 'light' as const }] : [])
    ];
  if (is(/alarm (system|kit|security)|security (system|kit)/i)) return [{ kind: 'alarm' }];
  if (is(/motion (sensor )?(light|flood)|floodlight|flood light/i)) return [{ kind: 'light' }];
  if (is(/power station/i) && (wh ?? watts))
    return [{ kind: 'station', wh: wh ?? (watts ?? 500) * 0.6, watts: watts ?? (wh ?? 500) * 1.5 }];
  if (is(/generator/i) && watts) return [{ kind: 'generator', watts }];
  // A UPS is built for minutes: about a sixth of an hour at what it can carry.
  if (is(/\bups\b|uninterruptible/i) && !is(/replacement battery/i))
    return [{ kind: 'ups', watts: watts ?? 600, wh: (watts ?? 600) * 0.17 }];
  if (is(/starlink|satellite internet/i)) return [{ kind: 'satellite' }];
  if (is(/\b(4g|5g|lte)\b/i) && is(/router|gateway|modem|failover/i)) return [{ kind: 'backup-line' }];
  return [];
}

export const GEAR_NAME: Record<GearKind, string> = {
  camera: 'Camera',
  light: 'Floodlight',
  lock: 'Front door lock',
  alarm: 'Alarm',
  ups: 'UPS',
  station: 'Power station',
  generator: 'Generator',
  satellite: 'Satellite internet',
  'backup-line': 'Mobile backup internet'
};
export const nameOf = ({ kind, view }: Pick<Gear, 'kind' | 'view'>): string =>
  kind === 'camera' ? (view === 'room' ? 'Server room' : 'Front door') : GEAR_NAME[kind];
