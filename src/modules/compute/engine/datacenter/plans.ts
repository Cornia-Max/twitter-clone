import { tryService } from '@/kernel/services';
import { localName } from '@/world/local-names';
import { fullName } from '@/world/personas';
import { allRegions, regionById } from '../regions';
import type { RegionSpec } from '../regions';
import type { SitePlan } from '@/contracts/compute';

/** Who runs the best known multi-tenant building in each market. */
const OPERATORS: Record<string, string> = {
  ashburn: 'Equinix DC11',
  'new-jersey': 'Equinix NY5',
  atlanta: 'QTS Atlanta Metro',
  miami: 'Equinix MI1',
  chicago: 'Digital Realty ORD10',
  dallas: 'Equinix DA11',
  houston: 'CyrusOne Houston West',
  phoenix: 'Iron Mountain AZP-2',
  reno: 'Switch Tahoe Reno',
  'council-bluffs': 'LightEdge Council Bluffs',
  'santa-clara': 'Equinix SV11',
  'los-angeles': 'CoreSite LA2',
  hillsboro: 'Flexential Hillsboro 2',
  quincy: 'Sabey Intergate.Quincy',
  montreal: 'eStruxture MTL-1',
  toronto: 'Equinix TR2',
  'sao-paulo': 'Equinix SP4',
  london: 'Equinix LD5',
  dublin: 'Equinix DB3',
  amsterdam: 'Equinix AM4',
  frankfurt: 'Equinix FR5',
  paris: 'Equinix PA3',
  madrid: 'Equinix MD2',
  stockholm: 'Equinix SK1',
  reykjavik: 'Verne Keflavik',
  warsaw: 'Equinix WA1',
  bucharest: 'NXDATA-1',
  tokyo: 'Equinix TY2',
  singapore: 'Equinix SG3',
  mumbai: 'Equinix MB1',
  sydney: 'Equinix SY4'
};

const cents = (usd: number): number => Math.round(usd) * 100;
const kwh = (region: RegionSpec, pue: number): number => Math.round(region.powerPrice * pue * 10_000) / 100;

/** What a socket and a new circuit of a house carry, by country. Continuous load is four fifths of the breaker. */
interface Wiring {
  volts: number;
  socketA: number;
  big: { volts: number; amps: number; phases?: 3; name: string };
}
const AMERICAN: Wiring = { volts: 120, socketA: 15, big: { volts: 240, amps: 50, name: '240 V, 50 A' } };
const BRITISH: Wiring = { volts: 230, socketA: 13, big: { volts: 230, amps: 32, name: '230 V, 32 A' } };
const EUROPEAN: Wiring = {
  volts: 230,
  socketA: 16,
  big: { volts: 230, amps: 16, phases: 3, name: 'three-phase 400 V, 16 A' }
};
const WIRING: Record<string, Wiring> = {
  US: AMERICAN,
  CA: AMERICAN,
  MX: AMERICAN,
  JM: { volts: 110, socketA: 15, big: { volts: 220, amps: 50, name: '220 V, 50 A' } },
  JP: { volts: 100, socketA: 15, big: { volts: 200, amps: 30, name: '200 V, 30 A' } },
  TT: { volts: 115, socketA: 15, big: { volts: 230, amps: 50, name: '230 V, 50 A' } },
  BB: { volts: 115, socketA: 15, big: { volts: 230, amps: 50, name: '230 V, 50 A' } },
  ...Object.fromEntries(['GB', 'IE', 'SG', 'NG', 'KE', 'GH', 'IN', 'ZA', 'AU', 'NZ'].map((c) => [c, BRITISH]))
};
const load = ({ volts, amps, phases = 1 }: { volts: number; amps: number; phases?: number }): number =>
  Math.round(volts * amps * phases * 0.08) / 100;

/** How dear a tradesman is there, against the United States. */
export function homeWages(): number {
  const locality = tryService('locality');
  const place = locality?.home();
  return place ? Math.min(1.3, Math.max(0.4, (locality?.rentLevel(place) ?? 1450) / 1450)) : 1;
}
/** Somebody from the area with a van: the same one for the whole home. */
const electrician = (region: RegionSpec): string =>
  `${(localName(`electrician:${region.city}`, region.countryCode)?.name ?? fullName(`electrician:${region.city}`)).split(' ').at(-1)} Electrical`;

/** Real household tariff where the player lives; the same price their bill at home is made of. */
export function homeKwhCents(): number | undefined {
  const cents = tryService('locality')?.homePower?.()?.kwhCents;
  return cents === undefined ? undefined : Math.round(cents * HOME_PUE * 100) / 100;
}
const HOME_PUE = 1.12;

function homePlans(region: RegionSpec): SitePlan[] {
  const wiring = WIRING[region.countryCode] ?? EUROPEAN;
  const socketKw = load({ volts: wiring.volts, amps: wiring.socketA });
  const bigKw = load(wiring.big);
  const supplier = tryService('locality')?.homePower?.()?.supplier ?? 'your electric utility';
  const common = {
    kind: 'home' as const,
    regionId: 'home',
    racks: 1,
    pue: HOME_PUE,
    redundancy: 'none' as const,
    upsMinutes: 0,
    generatorHours: 0,
    fibreCarriers: 1,
    uplinkGbps: 1,
    monthlyCents: 0,
    kwhCents: homeKwhCents() ?? kwh(region, HOME_PUE),
    termMonths: 0
  };
  return [
    {
      ...common,
      id: 'home:outlet',
      name: 'Spare room, wall outlet',
      powerKw: socketKw,
      rackKw: socketKw,
      cooling: 'Room air conditioning',
      upfrontCents: 0,
      leadDays: 0,
      notes: [
        `One ${wiring.volts} V, ${wiring.socketA} A socket carries ${socketKw} kW continuously: a workstation with ${socketKw < 2 ? 'two cards' : 'three or four cards'}.`,
        `The electricity is on your household bill from ${supplier}. One internet line, no backup power.`
      ]
    },
    {
      ...common,
      id: 'home:240v',
      name: `Garage, new ${wiring.big.name} circuit`,
      operator: electrician(region),
      powerKw: bigKw,
      rackKw: bigKw,
      cooling: 'Garage door and room air conditioning',
      upfrontCents: cents(1850 * homeWages()),
      leadDays: 6,
      notes: [
        `An electrician pulls the circuit with permit and inspection: ${bigKw} kW continuously.`,
        `Cooling is the limit in summer. The electricity is on your household bill from ${supplier}. One internet line, no backup power.`
      ]
    }
  ];
}

function metroPlans(region: RegionSpec): SitePlan[] {
  if (!region.coloPerKw || !region.sqftYear) return [];
  const operator = OPERATORS[region.id] ?? `${region.city} colocation`;
  const retail = region.coloPerKw * 1.45;
  const colo = {
    kind: 'colo' as const,
    regionId: region.id,
    operator,
    pue: 1.38,
    redundancy: 'N+1' as const,
    upsMinutes: 10,
    generatorHours: 72,
    fibreCarriers: 3,
    kwhCents: kwh(region, 1.38)
  };
  return [
    {
      ...colo,
      id: `${region.id}:cabinet`,
      name: `${operator}, locked cabinet`,
      powerKw: 8,
      racks: 1,
      rackKw: 8,
      cooling: 'Raised floor, hot aisle containment',
      uplinkGbps: 10,
      upfrontCents: cents(2400 + retail * 8),
      monthlyCents: cents(retail * 8 + 350 + 600),
      leadDays: 10,
      termMonths: 12,
      notes: [
        '42U cabinet with A+B power, one cross connect and a 10G blended uplink.',
        'Remote hands around the clock.'
      ]
    },
    {
      ...colo,
      id: `${region.id}:cage`,
      name: `${operator}, private cage`,
      powerKw: 60,
      racks: 5,
      rackKw: 12,
      cooling: 'Hot aisle containment',
      uplinkGbps: 100,
      upfrontCents: cents(28_000 + region.coloPerKw * 1.12 * 60 * 2),
      monthlyCents: cents(region.coloPerKw * 1.12 * 60 + 1050 + 3200),
      leadDays: 35,
      termMonths: 36,
      notes: ['Five 12 kW racks in a private cage.', 'First and last month due at signing, 36-month term.']
    },
    {
      ...colo,
      id: `${region.id}:suite`,
      name: `${operator}, high-density suite`,
      powerKw: 320,
      racks: 8,
      rackKw: 40,
      pue: 1.3,
      kwhCents: kwh(region, 1.3),
      cooling: 'Rear-door heat exchangers, liquid ready',
      uplinkGbps: 400,
      upfrontCents: cents(210_000 + region.coloPerKw * 320 * 3),
      monthlyCents: cents(region.coloPerKw * 320 + 2100 + 9500),
      leadDays: 84,
      termMonths: 60,
      notes: ['Eight 40 kW racks for HGX and DGX systems.', 'Three months deposit, 60-month term.']
    },
    {
      id: `${region.id}:lease`,
      kind: 'lease',
      name: `12,000 sq ft industrial shell, ${region.city}`,
      regionId: region.id,
      powerKw: 1000,
      racks: 40,
      rackKw: 25,
      pue: 1.32,
      cooling: 'Packaged rooftop units, containment',
      redundancy: 'N',
      upsMinutes: 8,
      generatorHours: 24,
      fibreCarriers: 2,
      uplinkGbps: 100,
      upfrontCents: cents(3_400_000 + (12_000 * region.sqftYear * 3) / 12),
      monthlyCents: cents((12_000 * region.sqftYear) / 12 + 7800),
      kwhCents: kwh(region, 1.32),
      leadDays: 245,
      termMonths: 84,
      notes: [
        'You fit out the shell: switchgear, UPS, generator, cooling and containment at $3.4M for 1 MW.',
        'The utility needs about eight months for the service upgrade.'
      ]
    },
    {
      id: `${region.id}:build`,
      kind: 'build',
      name: `5 MW data center, ${region.city}`,
      regionId: region.id,
      powerKw: 5000,
      racks: 130,
      rackKw: 60,
      pue: 1.21,
      cooling: 'Chilled water with free cooling, direct liquid loops',
      redundancy: '2N',
      upsMinutes: 12,
      generatorHours: 72,
      fibreCarriers: 4,
      uplinkGbps: 1600,
      upfrontCents: cents(57_500_000),
      monthlyCents: cents(88_000),
      kwhCents: kwh(region, 1.21),
      leadDays: 640,
      termMonths: 0,
      notes: [
        'Land, shell, 2N power and cooling at $11.5M per megawatt.',
        'Twenty-one months from permit to commissioning; property tax and facility contracts from then on.'
      ]
    }
  ];
}

export function sitePlans(regionId?: string): SitePlan[] {
  const regions = regionId ? [regionById(regionId)] : allRegions();
  return regions.flatMap((r) =>
    !r ? [] : r.kind === 'home' ? homePlans(r) : r.kind === 'metro' ? metroPlans(r) : []
  );
}
export const planById = (id: string): SitePlan | undefined =>
  sitePlans(id.split(':')[0]).find((p) => p.id === id);

/** What happens between signing and power-on, as shares of the lead time. */
export const MILESTONES: Record<SitePlan['kind'], [title: string, share: number][]> = {
  home: [
    ['Permit filed', 0.2],
    ['Circuit installed', 0.75],
    ['Inspection passed', 1]
  ],
  colo: [
    ['Contract countersigned', 0.1],
    ['Power and cage work', 0.65],
    ['Cross connects tested', 0.9],
    ['Handover', 1]
  ],
  lease: [
    ['Permits granted', 0.18],
    ['Switchgear delivered', 0.55],
    ['Utility service energised', 0.85],
    ['Commissioning passed', 1]
  ],
  build: [
    ['Site plan approved', 0.15],
    ['Foundation and shell', 0.45],
    ['Generators and chillers set', 0.72],
    ['Utility service energised', 0.9],
    ['Commissioning passed', 1]
  ]
};
