import { clock, DAY, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { inHomeTime } from '@/world/brief';
import { recall } from '@/world/journal';
import { money, usd } from '@/world/money';
import { metresBetween } from './where';
import type {} from '@/contracts/crime';
import type {} from '@/contracts/security';
import type { Place } from '@/contracts/outside';
import type { Case } from './state';

/*
 * What is true. The caller says one thing, the world knows another: whoever arrives finds this and not the story.
 */

const when = (at: number): string =>
  inHomeTime(at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Trouble everybody in town knows about: control rooms are busy with it, and people on the way are slowed by it. */
export function publicTrouble(): string[] {
  const outage = tryService('local')?.outage();
  const hazards = tryService('compute')?.hazards({ active: true }) ?? [];
  return [
    ...(outage && !outage.endedAt
      ? [`Power is out in the player's street since ${when(outage.startedAt)}: ${outage.cause}.`]
      : []),
    ...hazards
      .filter(
        ({ kind }) => !['hardware_failure', 'maintenance', 'fiber_cut', 'cooling_failure'].includes(kind)
      )
      .slice(0, 3)
      .map(({ title, severity, regionId }) => `${title} (${severity})${regionId ? `, ${regionId}` : ''}.`)
  ];
}

/** How the player's own machines are at a place, when some stand there. */
function machinesAt(place: Place): string[] {
  const center = tryService('datacenter');
  if (!center) return [];
  return center
    .sites()
    .filter(
      ({ id, kind, status }) =>
        status !== 'closed' && (id === place.id || (kind === 'home' && place.kind === 'home'))
    )
    .flatMap((site) => {
      const nodes = center.nodes(site.id);
      const climate = center.climate(site.id);
      const broken = nodes.filter(({ status }) => status === 'offline' || status === 'degraded');
      if (!nodes.length && site.kind === 'home') return [];
      return [
        `${site.name}: ${nodes.length} servers in ${site.racks} racks, status ${site.status}.${
          climate
            ? ` The air at the servers is ${Math.round(climate.inletC)} °C (normal is 18 to 27, above 40 is dangerous for them), load ${Math.round(climate.itKw)} kW.`
            : ''
        }${
          broken.length
            ? ` Not working: ${broken
                .map(({ name }) => name)
                .slice(0, 6)
                .join(', ')}.`
            : ' All of them work.'
        }`,
        ...(tryService('compute')?.hazards({ active: true }) ?? [])
          .filter(({ datacenterId }) => datacenterId === site.id)
          .map(({ title, detail }) => `There: ${title}. ${detail}`),
        ...center
          .workOrders()
          .slice(-40)
          .filter(({ siteId }) => siteId === site.id)
          .slice(-2)
          .map(({ title }) => `Work order there: ${title}.`)
      ];
    });
}

/** Everything this world really knows that has to do with a call. Never shown to the call-taker. */
export function truthAbout(one: Pick<Case, 'what' | 'lines' | 'place'>): string {
  const now = clock.now();
  const words = `${one.what} ${one.lines
    .filter(({ from }) => from === 'player')
    .map(({ text }) => text)
    .join(' ')}`;
  const around = tryService('outside')?.around();
  const near = around && metresBetween(around.place, one.place) < 120;
  const incidents = (tryService('security')?.incidents() ?? [])
    .filter(({ startedAt }) => now - startedAt < 21 * DAY)
    .slice(0, 4);
  const spent = money
    .get()
    .txns.filter(
      ({ amountCents, at, status }) => amountCents <= -30_000 && now - at < 10 * DAY && status !== 'declined'
    )
    .sort((a, b) => a.amountCents - b.amountCents)
    .slice(0, 5);
  const holdings = tryService('property')?.book().holdings ?? [];
  const heard = tryService('outside')?.whereabouts();
  return [
    near
      ? `What is happening around the player right now, as it really is:\n${around.text}`
      : heard && metresBetween(heard.place, one.place) < 120
        ? 'The player is at that place. Who else lives, works or is visiting there is not recorded anywhere.'
        : 'The player is not at that place now.',
    ...(one.place.kind === 'home'
      ? []
      : [
          'That place is not the home of the player. No shut door is between them and the crew: the crew walks up to them, nobody knocks, nobody asks for a door to be opened.'
        ]),
    ...machinesAt(one.place),
    ...(tryService('crime')?.truth() ?? []),
    ...publicTrouble(),
    ...(holdings.length
      ? [
          `Buildings of the player: ${Object.values(holdings)
            .map(
              ({ title, listing }) =>
                `${title}${listing.title && listing.title !== title ? ` (${listing.title})` : ''}`
            )
            .slice(0, 5)
            .join('; ')}.`
        ]
      : []),
    ...incidents.map(
      ({ kind, target, startedAt, status, lossCents, noticed }) =>
        `Attack on the player's computers or accounts: ${kind.replace('_', ' ')} on ${target}, since ${when(startedAt)}, ${status}, cost ${usd(lossCents)}${noticed ? '' : ' (the player does not know about it)'}.`
    ),
    ...(spent.length
      ? [
          `Large payments that really left the player's accounts in the last days: ${spent
            .map(
              ({ amountCents, merchant, memo, at }) =>
                `${usd(-amountCents)} to ${merchant}${memo ? ` (${memo})` : ''}, ${when(at)}`
            )
            .join('; ')}.`
        ]
      : ["No payment above $300 left the player's accounts in the last ten days."]),
    ...recall({ about: words, limit: 7, since: now - 30 * DAY, everything: true }).map(
      (line) => `Known: ${line}`
    )
  ].join('\n');
}

/** What the caller's phone says about itself on the call-taker's screen. */
export const minutesAgo = (at: number): string => {
  const span = clock.now() - at;
  return span < HOUR
    ? `${Math.max(1, Math.round(span / 60_000))} minutes ago`
    : span < 2 * DAY
      ? `${Math.round(span / HOUR)} hours ago`
      : `${Math.round(span / DAY)} days ago`;
};
