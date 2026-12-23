import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { activeEmployees, teamSkill } from '@/world/company';
import { simNow } from '../sim';
import { nextOfficeHour } from './supply';
import { siteById } from './sites';
import type { Crew } from '@/contracts/compute';
import type { Cents, Id, Ms } from '@/contracts/common';
import type {} from '@/contracts/outside';

export interface CrewOption {
  crew: Crew;
  label: string;
  hourlyCents: Cents;
  startsInMs: Ms;
  available: boolean;
  note?: string;
  /** Multiplier on the time a professional needs. */
  pace: number;
  technician?: string;
}

/** The employee who knows servers best, on shift or not. */
function engineer(): { name: string; skill: number } | null {
  const best = activeEmployees()
    .filter((e) => e.status === 'active' && (e.skills.infra ?? 0) > 0.2)
    .sort((a, b) => (b.skills.infra ?? 0) - (a.skills.infra ?? 0))[0];
  return best ? { name: getActor(best.actorId)?.name ?? best.title, skill: best.skills.infra ?? 0 } : null;
}

/** Who can work on a site, what they cost and when they would be there. */
export function crewsFor(siteId: Id): CrewOption[] {
  const site = siteById(siteId);
  if (!site) return [];
  const now = simNow();
  const lead = engineer();
  const team = teamSkill('infra');
  const home = site.kind === 'home';
  const here = home || tryService('outside')?.whereabouts().place.id === siteId;
  return [
    {
      crew: 'self',
      label: 'Do it yourself',
      hourlyCents: 0,
      startsInMs: here ? 5 * MINUTE : DAY,
      available: true,
      note: here ? undefined : 'You have to travel to the site first.',
      pace: 1.6
    },
    {
      crew: 'team',
      label: lead ? `Your team (${lead.name})` : 'Your team',
      hourlyCents: 0,
      startsInMs: ((home ? 1 : 2.5) * HOUR) / Math.max(0.6, team),
      available: !!lead,
      note: lead ? undefined : 'Nobody on your payroll knows servers. Hire an infrastructure engineer.',
      pace: 1.15 / (0.7 + 0.45 * team),
      technician: lead?.name
    },
    {
      crew: 'contractor',
      label: site.kind === 'colo' ? 'Remote hands' : 'Contract technician',
      hourlyCents: site.kind === 'colo' ? 22_500 : 16_500,
      // Colocation staff is on site day and night; anyone else comes during office hours.
      startsInMs: site.kind === 'colo' ? 1.5 * HOUR : nextOfficeHour(now, 3 * HOUR, site.regionId) - now,
      available: true,
      pace: 1
    }
  ];
}
