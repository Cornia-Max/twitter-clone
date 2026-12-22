import { mustSku, skuById } from '../catalog';
import type { Component, ServerModel, StockItem } from '@/contracts/compute';

const model = (
  id: string,
  vendor: ServerModel['vendor'],
  name: string,
  description: string,
  skuId: string,
  gpuCount: number,
  host: [cpu: string, vcpus: number, ramGb: number, storageTb: number],
  body: [units: number, hostWatts: number],
  priceUsd: number,
  leadDays: [number, number],
  warrantyMonths: number,
  more: Partial<ServerModel> = {}
): ServerModel => ({
  id,
  vendor,
  name,
  description,
  skuId,
  gpuCount,
  cpu: host[0],
  vcpus: host[1],
  ramGb: host[2],
  storageTb: host[3],
  units: body[0],
  watts: Math.round(body[1] + gpuCount * (skuById(skuId)?.tdpWatts ?? 0)),
  cooling: 'air',
  psuRedundant: vendor !== 'Custom',
  datacenterOnly: vendor !== 'Custom',
  priceCents: priceUsd * 100,
  leadDays,
  warrantyMonths,
  ...more
});

/** Systems a distributor sells, at street prices of late 2026. */
export const SERVER_MODELS: ServerModel[] = [
  model(
    'dgx-b300',
    'NVIDIA',
    'NVIDIA DGX B300',
    '8x B300 SXM, 2.3 TB HBM3e, 8x 800G OSFP',
    'b300-sxm',
    8,
    ['2x Intel Xeon 6776P', 256, 2048, 38],
    [10, 5200],
    562_000,
    [98, 154],
    36
  ),
  model(
    'dgx-b200',
    'NVIDIA',
    'NVIDIA DGX B200',
    '8x B200 SXM, 1.4 TB HBM3e, 4x 400G OSFP',
    'b200-sxm',
    8,
    ['2x Intel Xeon Platinum 8570', 224, 2048, 34],
    [10, 6300],
    478_000,
    [56, 98],
    36
  ),
  model(
    'dgx-h200',
    'NVIDIA',
    'NVIDIA DGX H200',
    '8x H200 SXM, 1.1 TB HBM3e, 8x 400G',
    'h200-sxm',
    8,
    ['2x Intel Xeon Platinum 8480C', 224, 2048, 34],
    [8, 4600],
    389_000,
    [35, 63],
    36
  ),
  model(
    'smci-b200',
    'Supermicro',
    'Supermicro SYS-A22GA-NBRT',
    'HGX B200 8-GPU, air cooled',
    'b200-sxm',
    8,
    ['2x Intel Xeon 6960P', 288, 2304, 31],
    [10, 5600],
    431_000,
    [49, 91],
    36
  ),
  model(
    'smci-h200',
    'Supermicro',
    'Supermicro SYS-821GE-TNHR',
    'HGX H200 8-GPU, 8U',
    'h200-sxm',
    8,
    ['2x Intel Xeon Platinum 8558', 192, 1536, 31],
    [8, 3600],
    318_000,
    [28, 56],
    36
  ),
  model(
    'smci-h100',
    'Supermicro',
    'Supermicro AS-8125GS-TNHR',
    'HGX H100 8-GPU, 8U',
    'h100-sxm',
    8,
    ['2x AMD EPYC 9554', 256, 1536, 31],
    [8, 3400],
    262_000,
    [14, 42],
    36
  ),
  model(
    'smci-mi300x',
    'Supermicro',
    'Supermicro AS-8125GS-TNMR2',
    '8x AMD Instinct MI300X OAM',
    'mi300x',
    8,
    ['2x AMD EPYC 9654', 384, 2304, 31],
    [8, 3600],
    198_000,
    [21, 49],
    36
  ),
  model(
    'dell-xe9680',
    'Dell',
    'Dell PowerEdge XE9680',
    '8x H200 SXM, 6U',
    'h200-sxm',
    8,
    ['2x Intel Xeon Platinum 8562Y+', 128, 2048, 30],
    [6, 3900],
    341_000,
    [35, 70],
    36
  ),
  model(
    'dell-r760xa',
    'Dell',
    'Dell PowerEdge R760xa',
    '4x L40S PCIe, 2U',
    'l40s',
    4,
    ['2x Intel Xeon Gold 6542Y', 96, 512, 7.7],
    [2, 900],
    58_500,
    [18, 35],
    36
  ),
  model(
    'smci-pro6000',
    'Supermicro',
    'Supermicro SYS-522GA-NRT',
    '8x RTX PRO 6000 Blackwell Server Edition, 5U',
    'rtx-pro-6000',
    8,
    ['2x Intel Xeon 6747P', 192, 1024, 15],
    [5, 1700],
    112_000,
    [18, 42],
    36
  ),
  model(
    'smci-l40s',
    'Supermicro',
    'Supermicro SYS-421GE-TNRT',
    '8x L40S PCIe, 4U',
    'l40s',
    8,
    ['2x Intel Xeon Gold 6548Y+', 128, 1024, 15],
    [4, 1300],
    97_000,
    [18, 35],
    36
  ),

  model(
    'ws-5090x2',
    'Custom',
    'Workstation, 2x RTX 5090',
    'Threadripper 7960X, 1600 W PSU, tower',
    'rtx-5090',
    2,
    ['AMD Threadripper 7960X', 48, 128, 4],
    [5, 260],
    11_900,
    [5, 11],
    24
  ),
  model(
    'ws-4090x4',
    'Custom',
    'Open frame, 4x RTX 4090',
    'EPYC 7443, PCIe 4.0 risers, two PSUs',
    'rtx-4090',
    4,
    ['AMD EPYC 7443', 48, 256, 4],
    [6, 330],
    13_800,
    [5, 12],
    12
  ),
  model(
    'ws-3090x4',
    'Custom',
    'Open frame, 4x RTX 3090 (used cards)',
    'EPYC 7302P, PCIe 4.0 risers, two PSUs',
    'rtx-3090',
    4,
    ['AMD EPYC 7302P', 32, 128, 2],
    [6, 290],
    5_600,
    [4, 9],
    6
  ),
  model(
    'ws-6000ada',
    'Custom',
    'Workstation, 2x RTX 6000 Ada',
    'Threadripper PRO 7965WX, tower',
    'rtx-6000-ada',
    2,
    ['AMD Threadripper PRO 7965WX', 48, 256, 4],
    [5, 280],
    19_400,
    [6, 13],
    36
  ),

  model(
    'used-a100x8',
    'Used',
    'Refurbished HGX A100 8-GPU 80 GB',
    'Inventec P47G6 or Supermicro 4124GO, tested, 90-day warranty',
    'a100-sxm-80',
    8,
    ['2x AMD EPYC 7763', 256, 1024, 15],
    [6, 2500],
    59_000,
    [3, 9],
    3
  ),
  model(
    'used-v100x8',
    'Used',
    'Refurbished DGX-1 (8x V100 16 GB)',
    'Tested, 90-day warranty',
    'v100-sxm2',
    8,
    ['2x Intel Xeon E5-2698 v4', 80, 512, 7.7],
    [3, 1000],
    4_900,
    [3, 8],
    3
  ),
  model(
    'used-t4x4',
    'Used',
    'Refurbished Dell R740, 4x T4',
    'Tested, 90-day warranty',
    't4',
    4,
    ['2x Intel Xeon Gold 6248', 80, 384, 3.8],
    [2, 520],
    4_200,
    [2, 7],
    3
  ),
  model(
    'used-a40x4',
    'Used',
    'Refurbished HPE DL380 Gen10+, 4x A40',
    'Tested, 90-day warranty',
    'a40',
    4,
    ['2x Intel Xeon Gold 6338', 128, 512, 7.7],
    [2, 700],
    16_900,
    [3, 8],
    3
  ),

  model(
    'frame-2',
    'Custom',
    'Tower barebone, 2 GPU slots',
    'Ryzen 9 9950X, X870E, 1600 W, for your own cards',
    '',
    0,
    ['AMD Ryzen 9 9950X', 32, 96, 2],
    [5, 220],
    2_350,
    [3, 7],
    24,
    { slots: 2 }
  ),
  model(
    'frame-4',
    'Custom',
    'Open frame barebone, 4 GPU slots',
    'EPYC 7443, four PCIe 4.0 x16 risers, 2x 1600 W',
    '',
    0,
    ['AMD EPYC 7443', 48, 128, 2],
    [6, 300],
    3_900,
    [4, 9],
    12,
    { slots: 4 }
  ),
  model(
    'frame-8',
    'Supermicro',
    'Supermicro AS-4125GS-TNRT barebone',
    '4U chassis for 8 double-width PCIe cards, 4x 2000 W',
    '',
    0,
    ['2x AMD EPYC 9354', 128, 768, 7.7],
    [4, 950],
    21_500,
    [12, 28],
    36,
    { slots: 8, datacenterOnly: true, psuRedundant: true }
  )
];
const models = new Map(SERVER_MODELS.map((m) => [m.id, m]));

/** Complete PCs from a shop: one card per box, whatever else is inside is ordinary. */
const shopPc = (skuId: string): ServerModel =>
  model(
    `pc-${skuId}`,
    'Custom',
    `Desktop PC, ${mustSku(skuId).name}`,
    'Prebuilt desktop',
    skuId,
    1,
    ['Desktop CPU', 24, 64, 2],
    [5, 170],
    Math.round(mustSku(skuId).usedUsd + 1200),
    [2, 6],
    12
  );

export const modelById = (id: string): ServerModel | undefined =>
  models.get(id) ?? (id.startsWith('pc-') && skuById(id.slice(3)) ? shopPc(id.slice(3)) : undefined);

export const PARTS: { kind: StockItem['kind']; title: string; unitCents: number }[] = [
  { kind: 'psu', title: 'Hot-swap power supply, 3000 W', unitCents: 62_000 },
  { kind: 'nvme', title: 'NVMe SSD, 7.68 TB U.2', unitCents: 94_000 },
  { kind: 'fan', title: 'Fan module', unitCents: 14_500 }
];

export interface ComponentSpec {
  /** Failures per server (or per GPU) and year in an air-conditioned hall at normal load. */
  perYear: number;
  perGpu?: boolean;
  repairHours: number;
  part?: StockItem['kind'];
  /** For parts that are not kept in stock. */
  partCents?: number;
  title: string;
}

/**
 * Annual failure rates from published fleets: GPUs around 5 % in moderate use (Meta reported 9 % under the load of
 * Llama 3), drives and memory around 1 %, supplies and boards below 2 %, plus hangs that only need a power cycle.
 */
export const COMPONENTS: Record<Component, ComponentSpec> = {
  gpu: { perYear: 0.05, perGpu: true, repairHours: 1.5, part: 'gpu', title: 'Failed GPU' },
  psu: { perYear: 0.03, repairHours: 0.5, part: 'psu', title: 'Power supply failure' },
  nvme: { perYear: 0.03, repairHours: 0.8, part: 'nvme', title: 'SSD failure' },
  dimm: { perYear: 0.04, repairHours: 1, partCents: 38_000, title: 'Memory module failing' },
  motherboard: { perYear: 0.008, repairHours: 4, partCents: 210_000, title: 'Mainboard failure' },
  fan: { perYear: 0.04, repairHours: 0.6, part: 'fan', title: 'Fan failure' },
  nic: { perYear: 0.012, repairHours: 0.8, partCents: 145_000, title: 'Network card failure' },
  firmware: { perYear: 0.3, repairHours: 0.25, title: 'Driver hang' }
};
