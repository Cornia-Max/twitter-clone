import { usd } from '@/world/money';
import { useReservations } from '../../engine';
import { dateOnly, skuName } from './labels';
import type { CloudProvider, Reservation } from '@/contracts/compute';

/** What is held for the player at one provider, as lines of label and value. */
export const useHeld = (provider: CloudProvider): { id: string; lines: [string, string][] }[] =>
  useReservations()
    .filter((r) => r.provider === provider)
    .map((r) => ({ id: r.id, lines: linesOf(r) }));

const linesOf = (r: Reservation): [string, string][] =>
  r.hourlyCents === undefined
    ? [
        [
          `${r.gpuCount.toLocaleString('en-US')}x ${skuName(r.skuId)}`,
          r.status === 'paused' ? 'Paused: fee unpaid' : 'Active'
        ],
        ['Monthly fee', `${usd(r.monthlyCents)} (${Math.round(r.discount * 100)}% off)`],
        ['Next fee', dateOnly(r.nextFeeAt)],
        ['Ends', dateOnly(r.endsAt)]
      ]
    : [
        [`${r.gpuCount.toLocaleString('en-US')}x ${skuName(r.skuId)}`, 'Active'],
        [
          'Price per GPU',
          r.hourlyCents ? `${usd(Math.round(r.hourlyCents))} / hr` : 'Covered by the contract'
        ],
        ['Agreed with', r.fromName ?? ''],
        ['Ends', dateOnly(r.endsAt)]
      ];
