import { localTime } from '@/world/orgs';
import { atHome, homeZone } from '@/world/ringing';
import type { Ms } from '@/contracts/common';

export const localHour = (at: Ms): number => localTime(homeZone(), at).hour;

/** '2027-01-05 14:00' on the player's clock, or a day alone, then in the morning. Undefined when it is none, or long past or far away. */
export function readTime(text: string | null | undefined, now: Ms): Ms | undefined {
  const found = /(\d{4}-\d{2}-\d{2})(?:[T ,]+(\d{1,2}):(\d{2}))?/.exec(text ?? '');
  const [hour, minute] = [Number(found?.[2] ?? 9), Number(found?.[3] ?? 0)];
  if (!found || hour > 23 || minute > 59) return undefined;
  const at = atHome(found[1], hour, minute);
  const DAY = 86_400_000;
  return at > now - DAY / 24 && at < now + 400 * DAY ? at : undefined;
}

/** Nobody is rung up between nine in the evening and eight in the morning, where they are. */
export const decentHour = (zone: string, at: Ms): boolean => {
  const { hour } = localTime(zone, at);
  return hour >= 8 && hour < 21;
};
