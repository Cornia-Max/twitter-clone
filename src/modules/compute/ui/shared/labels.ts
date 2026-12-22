import { cloud, mustSku, regionById, skuById } from '../../engine';
import type { Machine, MachineStatus, Payment } from '@/contracts/compute';

/** '$0.69', '$0.0074': hourly amounts keep enough digits to be told from zero. */
export function rate(cents: number): string {
  const dollars = Math.abs(cents) / 100;
  const digits = dollars === 0 || dollars >= 0.1 ? 2 : dollars >= 0.01 ? 3 : 4;
  return `$${dollars.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: Math.max(digits, dollars < 10 ? 3 : 2)
  })}`;
}

/** Money that ticks while one watches: cut off, never rounded up. */
export function balanceText(cents: number): string {
  const whole = Math.floor(cents + 1e-6);
  const dollars = (Math.abs(whole) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${whole < 0 ? '-' : ''}$${dollars}`;
}

/** What became of a card payment that the cardholder disputed at the bank. */
export const disputeNote = ({ dispute }: Payment): string =>
  !dispute
    ? ''
    : dispute.status === 'open'
      ? 'Disputed by the cardholder'
      : 'Reversed by the bank (chargeback)';

export const skuName = (id: string): string => skuById(id)?.name ?? id;
export const gpuLabel = (m: { skuId: string; gpuCount: number }): string =>
  `${m.gpuCount}x ${skuName(m.skuId)}`;
export const totalVram = (m: { skuId: string; gpuCount: number }): number =>
  mustSku(m.skuId).vramGb * m.gpuCount;
export const cityOf = (regionId: string): string => regionById(regionId)?.city ?? regionId;
export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export const isUp = (status: MachineStatus): boolean => status === 'running' || status === 'degraded';
export const isDown = (status: MachineStatus): boolean => status === 'offline' || status === 'maintenance';
export const isBusy = (status: MachineStatus): boolean => status === 'provisioning' || status === 'starting';

/** Disk prices of one machine, cents per hour. */
export function diskRates(m: Pick<Machine, 'diskGb' | 'containerDiskGb' | 'networkVolumeId'>): {
  running: number;
  stopped: number;
} {
  const sizes = { volumeGb: m.networkVolumeId ? 0 : m.diskGb, containerGb: m.containerDiskGb ?? 0 };
  return {
    running: cloud.storageHourlyCents({ ...sizes, running: true }),
    stopped: cloud.storageHourlyCents({ ...sizes, running: false })
  };
}

export const dateTime = (at: number): string =>
  new Date(at).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
export const dateOnly = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
