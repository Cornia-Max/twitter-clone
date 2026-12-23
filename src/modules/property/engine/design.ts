import { tryService } from '@/kernel/services';
import { clamp } from '@/kernel/rng';
import { rulesAt } from './country';
import { extentOf } from './footprint';
import { areaText } from './state';
import type { Plant, PowerTariff } from '@/contracts/compute';
import type { Design, FloorPlan, HallPlan, Holding, Listing, Room } from '@/contracts/property';

/*
 * From decisions to a hall: how many machines, how much ground, what it draws on the hottest evening, what it costs.
 * Calibrated on the cost of a watt of critical load (Turner & Townsend 2026: $10 to $18 with shell, about $12 on average).
 */

const spares = (needed: number, redundancy: HallPlan['redundancy']): number =>
  redundancy === '2N' ? needed * 2 : redundancy === 'N+1' ? needed + 1 : needed;
/** The size of a machine that people really order for a load like that. */
const sizeFor = (kw: number, sizes: number[]): number =>
  sizes.find((size) => kw / size <= 5) ?? sizes[sizes.length - 1];

const COOLERS: Record<HallPlan['cooling'], { sizes: number[]; usdKw: number; m2: number }> = {
  air: { sizes: [60, 120, 250, 500], usdKw: 1150, m2: 9 },
  evaporative: { sizes: [200, 400, 1000], usdKw: 880, m2: 14 },
  liquid: { sizes: [150, 350, 800, 1600], usdKw: 1720, m2: 11 }
};
/** What one rack can shed with that kind of cooling. */
export const DENSITY: Record<HallPlan['cooling'], number> = { air: 45, evaporative: 45, liquid: 140 };

export function plantFor(
  listing: Listing,
  plan: HallPlan,
  {
    feeder,
    contractKw,
    transformerKva,
    tariff
  }: Pick<Plant, 'feeder' | 'contractKw' | 'transformerKva' | 'tariff'>,
  design?: Design,
  holdingId = ''
): Plant {
  const itKw = plan.racks * plan.rackKw;
  const climate = tryService('locality')?.climate(listing.place) ?? { meanC: 15, swingC: 9 };
  const hottest = climate.meanC + climate.swingC + (climate.meanC > 24 ? 5 : 9);
  const upsUnit = sizeFor(itKw, [30, 60, 100, 250, 500, 1000, 1500]);
  const heat = itKw / 0.96;
  const { sizes } = COOLERS[plan.cooling];
  const coolUnit = sizeFor(heat, sizes);
  return {
    holdingId,
    lat: listing.place.lat,
    lon: listing.place.lon,
    climate: { ...climate, seen: {} },
    feeder,
    secondFeeder: plan.secondFeeder,
    contractKw,
    transformerKva,
    powerFactor: 0.96,
    ups: { units: spares(Math.ceil(itKw / upsUnit), plan.redundancy), unitKw: upsUnit, efficiency: 0.96 },
    cooling: {
      kind: plan.cooling,
      units: spares(Math.ceil(heat / coolUnit), plan.redundancy),
      unitKw: coolUnit,
      designC: Math.max(35, Math.ceil(hottest))
    },
    generators: design
      ? { ...design.generators, refuel: plan.refuel }
      : { units: 0, unitKw: 0, litres: 0, refuel: plan.refuel },
    battery: { kw: plan.batteryKwh / 2, kwh: plan.batteryKwh },
    solarKwp: plan.solarKwp,
    acoustics: {
      screened: plan.screened,
      boundaryM: Math.max(6, Math.round((Math.sqrt(listing.lotM2) - Math.sqrt(listing.footprintM2)) / 2)),
      homesM: listing.homesM,
      nightLimitDb: rulesAt(listing.place).nightDb
    },
    tenants: [],
    tariff
  };
}

const FLAT: PowerTariff = {
  name: '',
  source: 'estimate',
  currency: 'USD',
  unit: 'kW',
  bands: [],
  demand: 0,
  fixed: 0
};

export function designHall(holding: Pick<Holding, 'listing' | 'grid'>, plan: HallPlan): Design {
  const { listing, grid } = holding;
  const itKw = plan.racks * plan.rackKw;
  const frame = {
    feeder: grid.feeder,
    contractKw: grid.contractKw,
    transformerKva: grid.transformerKva,
    tariff: FLAT
  };
  const plant = plantFor(listing, plan, frame);
  const estimate = tryService('halls')?.estimate(plant, itKw) ?? {
    hottestC: 35,
    meterKw: itKw * 1.38,
    coolingLimitKw: 0,
    pue: 1.3,
    homesDb: 0,
    boundaryDb: 0,
    waterM3Day: 0,
    sunHours: 1200
  };
  const meterKw = Math.ceil(estimate.meterKw / 5) * 5;
  const generatorUnit = sizeFor(meterKw, [100, 250, 500, 1000, 2000, 3000]);
  const engines = plan.generatorHours ? spares(Math.ceil(meterKw / generatorUnit), plan.redundancy) : 0;
  const litres = Math.round((plan.generatorHours * meterKw * 0.27) / 100) * 100;

  const boxes = plan.shape === 'containers' ? Math.ceil(plan.racks / 18) : 0;
  // Front and back of a rack plus its share of the aisles; liquid needs a row of pumps instead of wide aisles.
  const hallM2 = boxes ? boxes * 30 : Math.ceil(plan.racks * (plan.cooling === 'liquid' ? 2.4 : 2.9) + 18);
  const roomsM2 = Math.ceil(
    28 + itKw * (plan.redundancy === '2N' ? 0.075 : 0.05) + (plan.security === 'guards' ? 22 : 8)
  );
  const coolers = plant.cooling;
  const yardM2 = Math.ceil(
    coolers.units * (COOLERS[plan.cooling].m2 + coolers.unitKw * 0.018) +
      engines * (12 + generatorUnit * 0.022) +
      (meterKw > 300 ? 26 : 8) +
      plan.batteryKwh * 0.012 +
      boxes * 42
  );

  const land = listing.kind === 'land';
  const building = rulesAt(listing.place).building;
  const night = plan.nightShifts ? 1.16 : 1;
  const areaM2 = (boxes ? 0 : hallM2) + roomsM2;
  const upsKw = plant.ups.units * plant.ups.unitKw;
  const lines: [label: string, usd: number][] = [
    [
      land ? 'Foundations and shell' : 'Demolition, slab and roof repairs',
      (land ? 1750 : 260) * areaM2 * night + (land ? 90_000 : 18_000)
    ],
    [
      boxes ? `${boxes} prefabricated modules` : 'Raised floor, containment, fire protection',
      boxes ? boxes * 240_000 : hallM2 * 980 * night + 45_000
    ],
    ['Switchgear, busbars and distribution', itKw * (plan.redundancy === '2N' ? 1650 : 980) * night + 40_000],
    [`UPS, ${plan.upsMinutes} minutes`, upsKw * (310 + plan.upsMinutes * 21)],
    [
      {
        air: 'Chillers and air handlers',
        evaporative: 'Cooling towers and pumps',
        liquid: 'Liquid loops, pumps, dry coolers'
      }[plan.cooling],
      coolers.units * coolers.unitKw * COOLERS[plan.cooling].usdKw * night
    ],
    ['Generators and diesel tanks', engines * generatorUnit * 690 + litres * 2.4 + (engines ? 25_000 : 0)],
    ['Battery storage', plan.batteryKwh * 390],
    ['Solar on the roof', plan.solarKwp * 1350],
    [
      {
        fence: 'Fence and locks',
        cameras: 'Fence, cameras, access control',
        guards: 'Gatehouse, cameras, mantrap'
      }[plan.security],
      { fence: 22_000, cameras: 74_000, guards: 185_000 }[plan.security]
    ],
    [`Fibre from ${plan.carriers} ${plan.carriers === 1 ? 'carrier' : 'carriers'}`, plan.carriers * 78_000],
    ['Sound walls and slow fans', plan.screened ? 30_000 + itKw * 58 : 0]
  ];
  const works = lines.reduce((sum, [, usd]) => sum + usd, 0) * building;
  const costs = [
    ...lines
      .filter(([, usd]) => usd > 0)
      .map(([label, usd]) => ({ label, usd: Math.round((usd * building) / 100) * 100 })),
    { label: 'Design and engineering', usd: Math.round((works * 0.065) / 100) * 100 },
    { label: 'Tests and commissioning', usd: Math.round((works * 0.028) / 100) * 100 }
  ];

  const roofM2 = land ? (boxes ? 0 : areaM2) : listing.footprintM2;
  // A panel of 1 m² gives 0.21 kW; a good half of a roof is free of vents, skylights and walkways.
  const solarMaxKwp = Math.floor(roofM2 * 0.55 * 0.21);
  const { units } = rulesAt(listing.place);
  const issues: Design['issues'] = [];
  const stop = (text: string): void => void issues.push({ text, stops: true });
  const warn = (text: string): void => void issues.push({ text, stops: false });
  const indoor = land ? listing.lotM2 * 0.6 : listing.floorM2;
  const outdoor = land ? listing.lotM2 - areaM2 : Math.max(0, listing.lotM2 - listing.footprintM2);
  if (areaM2 > indoor)
    stop(`The rooms need ${areaText(areaM2, units)}, there are ${areaText(indoor, units)}.`);
  if (yardM2 > outdoor)
    stop(
      `Coolers, generators and transformer need ${areaText(yardM2, units)} outside, the yard has ${areaText(outdoor, units)}.`
    );
  if (plan.rackKw > DENSITY[plan.cooling])
    stop(
      `${plan.rackKw} kW a rack cannot be cooled with air. Choose liquid cooling or at most ${DENSITY[plan.cooling]} kW.`
    );
  if (plan.solarKwp > solarMaxKwp) stop(`The roof carries at most ${solarMaxKwp} kWp.`);
  if (!land && !boxes && listing.clearM < 3.2)
    warn(`Clear height of ${listing.clearM} m: no room for a raised floor, cables go overhead.`);
  if (meterKw > grid.contractKw)
    warn(
      `Needs ${meterKw.toLocaleString('en-US')} kW at the meter, the connection allows ${grid.contractKw.toLocaleString('en-US')} kW.`
    );
  if (
    plan.secondFeeder &&
    !grid.studies.some((s) => s.secondFeeder && ['accepted', 'energised'].includes(s.status))
  )
    warn('The second feeder has to be ordered from the utility.');
  const { nightDb } = rulesAt(listing.place);
  if (estimate.homesDb > nightDb)
    warn(`${Math.round(estimate.homesDb)} dB at the nearest homes, ${nightDb} dB are allowed by night.`);
  if (!plan.generatorHours && !plan.batteryKwh && !plan.secondFeeder)
    warn(`Without generators the hall goes dark ${plan.upsMinutes} minutes after the street does.`);
  if (listing.zoning.dataHall !== 'allowed')
    warn(
      `Zone ${listing.zoning.code}: the town decides about a data hall in a ${listing.zoning.dataHall === 'hearing' ? 'public hearing' : 'variance procedure'}.`
    );

  return {
    itKw,
    ups: { units: plant.ups.units, unitKw: plant.ups.unitKw },
    coolers: { units: coolers.units, unitKw: coolers.unitKw },
    generators: { units: engines, unitKw: engines ? generatorUnit : 0, litres },
    meterKw,
    transformerKva:
      [160, 250, 400, 630, 1000, 1600, 2500, 5000, 10_000, 16_000, 25_000].find(
        (kva) => kva * 0.96 >= meterKw * 1.05
      ) ?? Math.ceil(meterKw / 5000) * 5500,
    pue: Math.round(estimate.pue * 100) / 100,
    hallM2,
    roomsM2,
    yardM2,
    waterM3Day: Math.round(estimate.waterM3Day * 10) / 10,
    homesDb: Math.round(estimate.homesDb),
    nightLimitDb: nightDb,
    solarMaxKwp,
    solarKwhYear: Math.round(plan.solarKwp * estimate.sunHours),
    costs,
    totalUsd: costs.reduce((sum, { usd }) => sum + usd, 0),
    issues
  };
}

/** A first plan that fits the building and what its connection can give. */
export function firstPlan(holding: Pick<Holding, 'listing' | 'grid'>): HallPlan {
  const { listing, grid } = holding;
  const plan: HallPlan = {
    racks: 10,
    rackKw: 20,
    cooling: 'air',
    redundancy: 'N+1',
    shape: listing.kind === 'land' ? 'containers' : 'hall',
    upsMinutes: 10,
    generatorHours: 24,
    refuel: true,
    batteryKwh: 0,
    solarKwp: 0,
    security: 'cameras',
    carriers: 2,
    secondFeeder: false,
    usedTransformer: false,
    screened: false,
    nightShifts: false
  };
  plan.racks = clamp(Math.floor((grid.contractKw * 0.7) / plan.rackKw), 2, 200);
  for (; plan.racks > 2; plan.racks = Math.max(2, Math.floor(plan.racks * 0.8)))
    if (!designHall(holding, plan).issues.some(({ stops }) => stops)) break;
  plan.screened = designHall(holding, plan).homesDb > rulesAt(listing.place).nightDb;
  return plan;
}

/* ----------------------------------------------------- floor plan ------------------------------------------------ */

/** Lays the rooms out to scale: machines in the yard, white space behind the wall, plant rooms at its back. */
export function floorPlan(listing: Listing, plan: HallPlan, design: Design): FloorPlan {
  const box = extentOf(listing.outline);
  const ratio = clamp(box.wide / Math.max(1, box.deep), 0.6, 2.4);
  const boxes = plan.shape === 'containers' ? Math.ceil(plan.racks / 18) : 0;
  const needed = design.roomsM2 + (boxes ? 0 : design.hallM2);
  const area = listing.kind === 'land' ? needed * 1.12 : Math.max(listing.footprintM2, needed * 1.05);
  const wide = Math.sqrt(area * ratio);
  const deep = area / wide;
  // The hall is as compact as the building allows, not a strip along the whole wall.
  const used = clamp(Math.max(Math.sqrt(needed * 2.8), needed / (deep - 1)), 6, wide - 1);
  const rooms: Room[] = [];

  /** Machines side by side in rows, the next group beside the last one while there is ground. */
  const reach = Math.min(wide, Math.max(used * 1.35, 30));
  let x = 0.5;
  let y = 1;
  let low = 1;
  const place = (id: string, label: string, count: number, w: number, d: number): void => {
    if (!count) return;
    const perRow = Math.max(1, Math.min(count, Math.floor((reach + 0.9) / (w + 0.9))));
    const span = perRow * (w + 0.9) - 0.9;
    const tall = Math.ceil(count / perRow) * (d + 0.8) - 0.8;
    // Room for its name, too.
    const taken = Math.max(span, label.length * reach * 0.0125);
    if (x > 0.5 && x + taken > reach) {
      x = 0.5;
      y = low + reach * 0.06;
    }
    rooms.push({
      id,
      label,
      x,
      y,
      wide: span,
      deep: tall,
      outside: true,
      items: Array.from({ length: count }, (_, i) => ({
        x: x + (i % perRow) * (w + 0.9),
        y: y + Math.floor(i / perRow) * (d + 0.8),
        wide: w,
        deep: d
      }))
    });
    low = Math.max(low, y + tall);
    x += taken + 1.8;
  };
  const large = design.meterKw > 300;
  place('transformer', 'Transformer', 1, large ? 3.2 : 1.6, large ? 2.6 : 1.4);
  const { generators, coolers } = design;
  place(
    'generators',
    'Generators',
    generators.units,
    2 + generators.unitKw * 0.0006,
    4.2 + generators.unitKw * 0.003
  );
  place('battery', 'Batteries', Math.ceil(plan.batteryKwh / 2000), 2.4, 6);
  place('coolers', 'Coolers', coolers.units, 2.2, 3 + coolers.unitKw * 0.004);
  place('modules', 'Modules', boxes, 2.5, 12.2);
  const yard = Math.max(6, low + reach * 0.07);

  const inner = used - 0.5;
  const hallDeep = boxes ? 0 : design.hallM2 / used;
  if (hallDeep) {
    const perRow = Math.max(1, Math.floor((inner - 2) / 0.62));
    const rows = Math.ceil(plan.racks / perRow);
    const pitch = Math.min(3.1, (hallDeep - 1.6) / rows);
    rooms.push({
      id: 'hall',
      label: 'Data hall',
      x: 0.5,
      y: yard + 0.4,
      wide: inner,
      deep: hallDeep,
      items: Array.from({ length: plan.racks }, (_, i) => ({
        x: 1.5 + (i % perRow) * 0.62,
        y: yard + 0.9 + Math.floor(i / perRow) * pitch,
        wide: 0.6,
        deep: Math.min(1.2, pitch * 0.62)
      }))
    });
  }
  const parts: [id: string, label: string, share: number][] = [
    ['ups', 'UPS, batteries', 0.4],
    ['switch', 'Switch room', 0.26],
    ['meet', 'Carriers', 0.16],
    ['ops', plan.security === 'guards' ? 'Guards' : 'Control', 0.18]
  ];
  let from = 0.5;
  for (const [id, label, share] of parts) {
    rooms.push({
      id,
      label,
      x: from,
      y: yard + 0.6 + hallDeep,
      wide: inner * share - 0.2,
      deep: Math.max(2.5, design.roomsM2 / used)
    });
    from += inner * share;
  }
  return {
    wide: Math.max(wide, ...rooms.map((room) => room.x + room.wide + 0.5)),
    deep: Math.max(yard + deep, ...rooms.map((room) => room.y + room.deep + 0.5)),
    building: { x: 0, y: yard, wide, deep },
    rooms
  };
}
