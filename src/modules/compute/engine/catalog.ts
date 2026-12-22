import type { GpuSku } from '@/contracts/compute';

/** What a card looks like from inside a machine: everything `nvidia-smi`, telemetry and failures need. */
export interface SkuSpec extends GpuSku {
  /** As the driver (and `torch.cuda.get_device_name()`) reports it. */
  deviceName: string;
  memoryMiB: number;
  idleWatts: number;
  /** Actively cooled desktop cards report a fan speed; passive ones print N/A. */
  fan: boolean;
  ecc: boolean;
  mig: boolean;
  /** Steady-state die temperature at full load with 22 °C intake air. */
  loadTempC: number;
  /** Interconnect inside one server. */
  link: 'nvlink' | 'nvlink-bridge' | 'pcie' | 'infinity' | 'ici';
  /** Street price second-hand, for resale and used servers. */
  usedUsd: number;
  /** Largest usable count in one host. */
  maxPerHost: number;
}

type Row = [
  id: string,
  name: string,
  deviceName: string,
  vramGb: number,
  memoryMiB: number,
  tflops: number,
  memBwGBs: number,
  tdpWatts: number,
  idleWatts: number,
  msrpUsd: number,
  usedUsd: number,
  link: SkuSpec['link'],
  flags: string,
  loadTempC: number,
  year: number,
  maxPerHost: number
];

/* Dense BF16/FP16 throughput (no sparsity) and memory figures from the vendors' data sheets. flags: f fan, e ECC, m MIG. */
const NVIDIA: Row[] = [
  [
    'b300-sxm',
    'B300',
    'NVIDIA B300',
    288,
    275040,
    2360,
    8000,
    1100,
    135,
    45_000,
    38_000,
    'nvlink',
    'em',
    62,
    2025,
    8
  ],
  [
    'b200-sxm',
    'B200',
    'NVIDIA B200',
    180,
    183359,
    2250,
    8000,
    1000,
    125,
    38_000,
    31_000,
    'nvlink',
    'em',
    64,
    2024,
    8
  ],
  [
    'h200-sxm',
    'H200 SXM',
    'NVIDIA H200',
    141,
    143771,
    989,
    4800,
    700,
    76,
    32_000,
    24_000,
    'nvlink',
    'em',
    63,
    2024,
    8
  ],
  [
    'h100-sxm',
    'H100 SXM',
    'NVIDIA H100 80GB HBM3',
    80,
    81559,
    989,
    3350,
    700,
    70,
    27_000,
    18_500,
    'nvlink',
    'em',
    62,
    2022,
    8
  ],
  [
    'h100-nvl',
    'H100 NVL',
    'NVIDIA H100 NVL',
    94,
    95830,
    835,
    3900,
    400,
    60,
    28_000,
    20_500,
    'nvlink-bridge',
    'em',
    66,
    2023,
    8
  ],
  [
    'h100-pcie',
    'H100 PCIe',
    'NVIDIA H100 PCIe',
    80,
    81559,
    756,
    2000,
    350,
    48,
    25_000,
    17_500,
    'pcie',
    'em',
    67,
    2022,
    8
  ],
  [
    'a100-sxm-80',
    'A100 SXM',
    'NVIDIA A100-SXM4-80GB',
    80,
    81920,
    312,
    2039,
    400,
    62,
    15_000,
    5_600,
    'nvlink',
    'em',
    60,
    2020,
    8
  ],
  [
    'a100-pcie-80',
    'A100 PCIe',
    'NVIDIA A100 80GB PCIe',
    80,
    81920,
    312,
    1935,
    300,
    45,
    14_500,
    7_400,
    'pcie',
    'em',
    64,
    2021,
    8
  ],
  [
    'a100-sxm-40',
    'A100 SXM 40GB',
    'NVIDIA A100-SXM4-40GB',
    40,
    40960,
    312,
    1555,
    400,
    54,
    11_000,
    2_400,
    'nvlink',
    'em',
    58,
    2020,
    8
  ],
  ['l40s', 'L40S', 'NVIDIA L40S', 48, 46068, 362, 864, 350, 35, 7_800, 6_200, 'pcie', 'e', 69, 2023, 8],
  ['l4', 'L4', 'NVIDIA L4', 24, 23034, 121, 300, 72, 12, 2_600, 1_900, 'pcie', 'e', 71, 2023, 8],
  ['a40', 'A40', 'NVIDIA A40', 48, 46068, 149.7, 696, 300, 30, 4_900, 3_000, 'pcie', 'e', 70, 2020, 10],
  [
    'rtx-pro-6000',
    'RTX PRO 6000',
    'NVIDIA RTX PRO 6000 Blackwell Server Edition',
    96,
    97887,
    503,
    1597,
    600,
    32,
    8_900,
    7_900,
    'pcie',
    'em',
    68,
    2025,
    8
  ],
  [
    'rtx-6000-ada',
    'RTX 6000 Ada',
    'NVIDIA RTX 6000 Ada Generation',
    48,
    49140,
    364,
    960,
    300,
    24,
    6_800,
    5_100,
    'pcie',
    'f',
    72,
    2022,
    8
  ],
  [
    'rtx-a6000',
    'RTX A6000',
    'NVIDIA RTX A6000',
    48,
    49140,
    154.8,
    768,
    300,
    22,
    4_650,
    3_100,
    'pcie',
    'f',
    74,
    2020,
    10
  ],
  [
    'rtx-a5000',
    'RTX A5000',
    'NVIDIA RTX A5000',
    24,
    24564,
    111.1,
    768,
    230,
    18,
    2_250,
    1_250,
    'pcie',
    'f',
    74,
    2021,
    10
  ],
  [
    'rtx-a4000',
    'RTX A4000',
    'NVIDIA RTX A4000',
    16,
    16376,
    76.7,
    448,
    140,
    12,
    1_000,
    560,
    'pcie',
    'f',
    76,
    2021,
    10
  ],
  [
    'rtx-5090',
    'RTX 5090',
    'NVIDIA GeForce RTX 5090',
    32,
    32607,
    419,
    1792,
    575,
    22,
    1_999,
    2_700,
    'pcie',
    'f',
    71,
    2025,
    8
  ],
  [
    'rtx-4090',
    'RTX 4090',
    'NVIDIA GeForce RTX 4090',
    24,
    24564,
    330,
    1008,
    450,
    18,
    1_599,
    1_950,
    'pcie',
    'f',
    68,
    2022,
    8
  ],
  [
    'rtx-3090',
    'RTX 3090',
    'NVIDIA GeForce RTX 3090',
    24,
    24576,
    142,
    936,
    350,
    24,
    1_499,
    740,
    'pcie',
    'f',
    73,
    2020,
    8
  ],
  [
    'v100-sxm2',
    'V100 SXM2',
    'Tesla V100-SXM2-16GB',
    16,
    16384,
    125,
    900,
    300,
    42,
    8_000,
    230,
    'nvlink',
    'e',
    60,
    2017,
    8
  ],
  ['t4', 'T4', 'Tesla T4', 16, 15360, 65, 320, 70, 9, 2_299, 520, 'pcie', 'e', 72, 2018, 8]
];

const OTHERS: (Row | [...Row, 'AMD' | 'Google'])[] = [
  [
    'mi300x',
    'MI300X',
    'AMD Instinct MI300X',
    192,
    196592,
    1307,
    5300,
    750,
    120,
    16_000,
    11_500,
    'infinity',
    'e',
    63,
    2023,
    8,
    'AMD'
  ],
  ['tpu-v5e', 'TPU v5e-1', 'TPU v5e', 16, 16384, 197, 819, 200, 60, 0, 0, 'ici', '', 55, 2023, 1, 'Google'],
  ['tpu-v6e', 'TPU v6e-1', 'TPU v6e', 32, 32768, 918, 1640, 300, 70, 0, 0, 'ici', '', 55, 2024, 1, 'Google']
];

const spec = (row: Row | [...Row, 'AMD' | 'Google']): SkuSpec => ({
  id: row[0],
  name: row[1],
  deviceName: row[2],
  vramGb: row[3],
  memoryMiB: row[4],
  tflops: row[5],
  memBwGBs: row[6],
  tdpWatts: row[7],
  idleWatts: row[8],
  msrpUsd: row[9],
  usedUsd: row[10],
  link: row[11],
  nvlink: row[11].startsWith('nvlink'),
  fan: row[12].includes('f'),
  ecc: row[12].includes('e'),
  mig: row[12].includes('m'),
  loadTempC: row[13],
  year: row[14],
  maxPerHost: row[15],
  vendor: row[16] ?? 'NVIDIA'
});

export const SKUS: SkuSpec[] = [...NVIDIA, ...OTHERS].map(spec);
const byId = new Map(SKUS.map((s) => [s.id, s]));

export const skuById = (id: string): SkuSpec | undefined => byId.get(id);
/** Machines only ever hold known cards. */
export function mustSku(id: string): SkuSpec {
  const found = byId.get(id);
  if (!found) throw new Error(`Unknown GPU "${id}"`);
  return found;
}

/** Matches the names providers, shops and mirrors use ('NVIDIA GeForce RTX 4090', 'H100 80GB HBM3', 'A100_SXM4'). */
export function skuByName(name: string): SkuSpec | undefined {
  const exact = SKUS.find((s) => s.id === name || s.deviceName === name || s.name === name);
  if (exact) return exact;
  const n = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const rules: [RegExp, string | ((n: string) => string)][] = [
    [/b300/, 'b300-sxm'],
    [/b200/, 'b200-sxm'],
    [/h200(?!nvl)/, 'h200-sxm'],
    [/h100nvl/, 'h100-nvl'],
    [/h100.*pcie/, 'h100-pcie'],
    [/h100/, 'h100-sxm'],
    [/a100.*40gb/, 'a100-sxm-40'],
    [/a100.*pcie|a100pcie/, 'a100-pcie-80'],
    [/a100/, 'a100-sxm-80'],
    [/l40s/, 'l40s'],
    [/pro6000(?!.*(maxq|mig|wk|workstation))/, 'rtx-pro-6000'],
    [/6000ada/, 'rtx-6000-ada'],
    [/a6000/, 'rtx-a6000'],
    [/a5000/, 'rtx-a5000'],
    [/a4000/, 'rtx-a4000'],
    [/5090/, 'rtx-5090'],
    [/4090/, 'rtx-4090'],
    [/3090(?!ti)/, 'rtx-3090'],
    [/v100/, 'v100-sxm2'],
    [/mi300x/, 'mi300x'],
    [/(^|nvidia|tesla)a40($|\D)/, 'a40'],
    [/(^|nvidia|tesla)l4($|\D)/, 'l4'],
    [/(^|nvidia|tesla)t4($|\D)/, 't4'],
    [/v5e/, 'tpu-v5e'],
    [/v6e/, 'tpu-v6e']
  ];
  const hit = rules.find(([pattern]) => pattern.test(n));
  return hit && byId.get(hit[1] as string);
}

/**
 * Share of ideal throughput left after synchronising `count` GPUs in one server: NVLink barely notices, PCIe pays for
 * every gradient that has to cross the root complex.
 */
export function linkEfficiency(link: SkuSpec['link'], count: number): number {
  if (count <= 1) return 1;
  const lossPerDoubling = { nvlink: 0.022, infinity: 0.03, ici: 0.02, 'nvlink-bridge': 0.06, pcie: 0.085 }[
    link
  ];
  return 1 - lossPerDoubling * Math.log2(count);
}
