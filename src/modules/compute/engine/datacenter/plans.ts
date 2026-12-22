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

function homePlans(region: RegionSpec): SitePlan[] {
  const common = {
    kind: 'home' as const,
    regionId: 'home',
    racks: 1,
    pue: 1.12,
    redundancy: 'none' as const,
    upsMinutes: 0,
    generatorHours: 0,
    fibreCarriers: 1,
    uplinkGbps: 1,
    monthlyCents: 0,
    kwhCents: kwh(region, 1.12),
    termMonths: 0
  };
  return [
    {
      ...common,
      id: 'home:outlet',
      name: 'Spare room, wall outlet',
      powerKw: 1.44,
      rackKw: 1.44,
      cooling: 'Room air conditioning',
      upfrontCents: 0,
      leadDays: 0,
      notes: [
        'One 15 A circuit carries 1.44 kW continuously: a single two-card workstation.',
        'Household electricity tariff, one internet line, no backup power.'
      ]
    },
    {
      ...common,
      id: 'home:240v',
      name: 'Garage, new 50 A circuit',
      powerKw: 9.6,
      rackKw: 9.6,
      cooling: 'Garage door and room air conditioning',
      upfrontCents: cents(1850),
      leadDays: 6,
      notes: [
        'An electrician pulls a 240 V 50 A circuit with permit and inspection: 9.6 kW continuously.',
        'Cooling is the limit in summer. Household tariff, one internet line, no backup power.'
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
