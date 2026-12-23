import { getReal, peekReal } from '../../data/client';

/** Machines of Inference Endpoints. The real list with its prices is asked for; this is what it said last. */
export interface Compute {
  /** 'aws-us-east-1-nvidia-l4-x1' */
  id: string;
  vendor: string;
  region: string;
  regionLabel: string;
  accelerator: 'cpu' | 'gpu' | 'neuron';
  type: string;
  size: string;
  architecture: string;
  count: number;
  memoryGb: number;
  gpuMemoryGb: number | null;
  usdPerHour: number;
  status: 'available' | 'low_availability' | 'not_available' | 'deprecated';
}

interface Listed {
  vendors: {
    name: string;
    status: string;
    regions: {
      name: string;
      label: string;
      status: string;
      computes: {
        id: string;
        accelerator: string;
        numAccelerators: number;
        memoryGb: number;
        gpuMemoryGb: number | null;
        instanceType: string;
        instanceSize: string;
        architecture: string;
        status: string;
        pricePerHour: number;
      }[];
    }[];
  }[];
}

const SOURCE = 'https://api.endpoints.huggingface.cloud/v2/provider';

const row = (
  place: [vendor: string, region: string, label: string],
  type: string,
  architecture: string,
  accelerator: Compute['accelerator'],
  sizes: [count: number, memoryGb: number, gpuMemoryGb: number | null, usdPerHour: number][]
): Compute[] =>
  sizes.map(([count, memoryGb, gpuMemoryGb, usdPerHour]) => ({
    id: `${place[0]}-${place[1]}-${type}-x${count}`,
    vendor: place[0],
    region: place[1],
    regionLabel: place[2],
    accelerator,
    type,
    size: `x${count}`,
    architecture,
    count,
    memoryGb,
    gpuMemoryGb,
    usdPerHour,
    status: 'available'
  }));

const VIRGINIA: [string, string, string] = ['aws', 'us-east-1', 'N. Virginia'];
const IRELAND: [string, string, string] = ['aws', 'eu-west-1', 'Ireland'];
const SAPPHIRE: [number, number, null, number][] = [
  [1, 2, null, 0.033],
  [2, 4, null, 0.067],
  [4, 8, null, 0.134],
  [8, 16, null, 0.268],
  [16, 32, null, 0.536]
];
const FALLBACK: Compute[] = [
  ...[VIRGINIA, IRELAND].flatMap((place) => [
    ...row(place, 'intel-spr', 'Intel Sapphire Rapids', 'cpu', SAPPHIRE),
    ...row(place, 'nvidia-t4', 'Nvidia T4', 'gpu', [[1, 15, 16, 0.5]]),
    ...row(place, 'nvidia-a10g', 'Nvidia A10G', 'gpu', [[1, 30, 24, 1]])
  ]),
  ...row(VIRGINIA, 'nvidia-l4', 'Nvidia L4', 'gpu', [
    [1, 30, 24, 0.8],
    [4, 185, 96, 3.8]
  ]),
  ...row(['aws', 'us-east-2', 'Ohio'], 'nvidia-rtx-pro-6000', 'Nvidia RTX PRO 6000 Blackwell', 'gpu', [
    [1, 256, 96, 2.75],
    [2, 512, 192, 5.5],
    [4, 1024, 384, 11],
    [8, 2048, 768, 22]
  ]),
  ...row(['aws', 'us-west-2', 'Oregon'], 'nvidia-h200', 'Nvidia H200', 'gpu', [
    [1, 256, 141, 5],
    [2, 512, 282, 10],
    [4, 1024, 564, 20],
    [8, 2048, 1128, 40]
  ])
];

const flat = (listed: Listed): Compute[] =>
  listed.vendors.flatMap((vendor) =>
    vendor.regions.flatMap((region) =>
      region.computes.map((one) => ({
        id: one.id,
        vendor: vendor.name,
        region: region.name,
        regionLabel: region.label,
        accelerator: one.accelerator as Compute['accelerator'],
        type: one.instanceType,
        size: one.instanceSize,
        architecture: one.architecture,
        count: one.numAccelerators,
        memoryGb: one.memoryGb,
        gpuMemoryGb: one.gpuMemoryGb,
        usdPerHour: one.pricePerHour,
        status: one.status as Compute['status']
      }))
    )
  );

const usable = (listed: Listed | null): Compute[] => {
  try {
    const list = listed ? flat(listed) : [];
    return list.length ? list : FALLBACK;
  } catch {
    return FALLBACK;
  }
};

/** At once, from what is remembered. */
export const computesNow = (): Compute[] => usable(peekReal<Listed>(SOURCE));
export const loadComputes = async (): Promise<Compute[]> => usable((await getReal<Listed>(SOURCE)).data);

export const roomOf = ({ gpuMemoryGb, memoryGb }: Compute): number => gpuMemoryGb ?? memoryGb;

/** Weights have to fit with room for what the model works on. */
export const needsGb = (bytes: number): number => (bytes / 1e9) * 1.2 + (bytes > 1e9 ? 1 : 0.3);
export const fits = (compute: Compute, bytes: number): boolean => roomOf(compute) >= needsGb(bytes);

/** The cheapest machine it fits on. Big models belong on a GPU. */
export function suggest(bytes: number, list = computesNow()): Compute | undefined {
  const open = list
    .filter(
      ({ status, accelerator }) =>
        (status === 'available' || status === 'low_availability') && accelerator !== 'neuron'
    )
    .filter((compute) => fits(compute, bytes) && (bytes < 1.5e9 || compute.accelerator === 'gpu'))
    .sort(
      (a, b) =>
        a.usdPerHour - b.usdPerHour || Number(b.region === 'us-east-1') - Number(a.region === 'us-east-1')
    );
  return open[0];
}

export const nameOf = (compute: Compute): string =>
  compute.accelerator === 'cpu'
    ? `${compute.count}x vCPU · ${compute.memoryGb} GB`
    : `${compute.count}x ${compute.accelerator === 'gpu' ? 'GPU' : 'Accelerator'} · ${compute.gpuMemoryGb} GB`;
/** '$0.033', '$0.8' as on the site. */
export const perHour = (value: number): string => `$${Number(value.toFixed(3))}`;
