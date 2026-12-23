import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { countryName } from '@/world/governments';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { NOT_DONE } from '@/world/powers';
import { destination } from './geo';
import type { Ability } from '@/contracts/actors';
import type { Site, WorkOrder } from '@/contracts/compute';
import type { Place } from '@/contracts/outside';

/** Where the well-known buildings really are: OpenStreetMap, by the address the operator gives. */
const BUILDINGS: Record<string, [lat: number, lon: number]> = {
  'Equinix DC11': [39.016, -77.4612],
  'Equinix NY5': [40.7786, -74.0723],
  'QTS Atlanta Metro': [33.7783, -84.4211],
  'Equinix MI1': [25.7824, -80.1931],
  'Digital Realty ORD10': [41.8538, -87.6184],
  'Equinix DA11': [32.801, -96.8195],
  'CyrusOne Houston West': [29.7303, -95.4474],
  'Iron Mountain AZP-2': [33.4547, -111.9762],
  'CoreSite LA2': [34.0581, -118.2354],
  'Flexential Hillsboro 2': [45.5543, -122.9142],
  'Sabey Intergate.Quincy': [47.2452, -119.8161],
  'eStruxture MTL-1': [45.5008, -73.5616],
  'Equinix SP4': [-23.498, -46.818],
  'Equinix DB3': [53.4071, -6.3569],
  'Equinix AM4': [52.3543, 4.9575],
  'Equinix PA3': [48.9276, 2.3489],
  'Equinix SK1': [59.3595, 17.9568],
  'Verne Keflavik': [63.9754, -22.578],
  'Equinix WA1': [52.2276, 21.0043],
  'NXDATA-1': [44.4816, 26.1207],
  'Equinix TY2': [35.615, 139.7491],
  'Equinix SG3': [1.2959, 103.7907],
  'Equinix MB1': [19.1124, 72.8887],
  'Equinix SY4': [-33.9193, 151.19]
};

/** Where the player's own servers stand: cabinets they rent and halls they built, as places one can go to. */
function placeOf(site: Site): Place | undefined {
  const region = tryService('compute')
    ?.regions()
    .find(({ id }) => id === site.regionId);
  if (!region) return undefined;
  const known = BUILDINGS[site.operator ?? ''];
  const seed = hash(site.id);
  return {
    id: site.id,
    name: site.name,
    kind: 'datacenter',
    category: site.kind === 'colo' ? 'Colocation data center' : 'Your data center',
    // Any other hall stands at the edge of its town.
    ...(known ? { lat: known[0], lon: known[1] } : destination(region, seed % 360, 4000 + (seed % 7000))),
    city: region.city,
    region: '',
    country: countryName(region.countryCode),
    countryCode: region.countryCode,
    timezone: `Etc/GMT${region.lon > 0 ? '-' : '+'}${Math.abs(Math.round(region.lon / 15))}`
  };
}

const inUse = (site: Site): boolean =>
  site.kind !== 'home' && site.status !== 'building' && site.status !== 'closed';

export const ownHalls = (): Place[] =>
  (tryService('datacenter')?.sites() ?? []).filter(inUse).flatMap((site) => placeOf(site) ?? []);

export function hallAt(place: Place): Site | undefined {
  if (place.kind !== 'datacenter') return undefined;
  const site = tryService('datacenter')?.site(place.id);
  return site && inUse(site) ? site : undefined;
}

const toDo = (site: Site): WorkOrder[] =>
  tryService('datacenter')
    ?.workOrders({ siteId: site.id, open: true })
    .filter(({ status }) => status === 'open') ?? [];

/** Whom one meets there and what is going on with the machines, '' where nothing of the player's stands. */
export function atTheRacks(place: Place): string {
  const site = hallAt(place);
  const centre = tryService('datacenter');
  if (!site || !centre) return '';
  const nodes = centre.nodes(site.id).filter(({ gone }) => !gone);
  const climate = centre.climate(site.id);
  const orders = toDo(site);
  return [
    site.kind === 'colo'
      ? `${playerName()} rents ${site.racks} ${site.racks === 1 ? 'cabinet' : 'cabinets'} here from ${site.operator ?? 'the operator'}, one customer among hundreds. Security at the entrance compares a passport with the customer list, hands out a visitor badge and has a technician walk along; other customers' cages are none of a visitor's business.`
      : `This hall belongs to ${playerName()}. Whoever works here works for them or for a contractor of theirs, and knows it.`,
    site.status === 'past_due' && 'A bill of theirs is overdue here, and the front desk has a note about it.',
    site.status === 'suspended' && 'Their account is suspended for unpaid bills: the cabinet stays locked.',
    nodes.length
      ? `Their machines here: ${nodes
          .slice(0, 10)
          .map(({ name, status, rack }) => `${name} in rack ${rack} (${status})`)
          .join(', ')}.`
      : 'None of their machines are here yet, the racks are empty.',
    climate && `The cold aisle has ${Math.round(climate.inletC)} °C.`,
    orders.length > 0 &&
      `Waiting to be repaired: ${orders.map(({ title, evidence }) => `${title}${evidence ? ` (${evidence})` : ''}`).join('; ')}.`
  ]
    .filter(Boolean)
    .join('\n');
}

/** What can be got done on the spot. */
export function hallDeeds(place: Place): Ability[] {
  const site = hallAt(place);
  const centre = tryService('datacenter');
  if (!site || !centre || site.status === 'suspended') return [];
  const nodes = centre.nodes(site.id).filter(({ gone }) => !gone);
  const orders = toDo(site);
  const hands = centre.crews(site.id).find(({ crew }) => crew === 'contractor');
  return [
    ...(nodes.length
      ? [
          {
            id: 'switch_machine',
            what: 'one of the player\'s own machines loses its power or gets it back, whoever pulls the cable or presses the button. text: "off", "on" or "cycle", then the name of the machine.',
            run: ({ text = '' }) => {
              const said = text.toLowerCase();
              const node = nodes.find(({ name }) => said.includes(name.toLowerCase())) ?? nodes[0];
              const action = /\bcycle\b/.test(said) ? 'cycle' : /\bon\b/.test(said) ? 'on' : 'off';
              const done = centre.power(node.id, action, `Power cut by hand at ${site.name}`);
              if (!done.ok) return `${NOT_DONE}${done.message ?? 'it does not answer'}`;
              return `${node.name} ${action === 'off' ? 'has no power any more and went dark' : 'has power again and is booting, which takes a few minutes'}.`;
            }
          } satisfies Ability
        ]
      : []),
    ...(orders.length
      ? [
          {
            id: 'start_repair',
            what: `starts the repair of what is broken, because the player asked for it. text: "staff" when the people here do it${hands ? `, ${usd(hands.hourlyCents)} an hour plus parts` : ''}, or "player" when the player does it with their own hands.`,
            run: ({ text = '' }) => {
              const own = text.toLowerCase().includes('player');
              const done = orders.map((order) => ({
                title: order.title,
                ...centre.dispatch(order.id, own ? 'self' : 'contractor')
              }));
              const begun = done.filter(({ ok }) => ok).map(({ title }) => title);
              return begun.length
                ? `${own ? playerName() : `The staff at ${site.name}`} started on the spot: ${begun.join('; ')}.`
                : `${NOT_DONE}${done[0]?.message ?? 'there is nothing to repair'}`;
            }
          } satisfies Ability
        ]
      : [])
  ];
}
