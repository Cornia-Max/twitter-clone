import type { Cents } from '@/contracts/common';
import type { MyCampaign } from './types';

/** What the payment processor keeps: 2.9% + $0.30 of every single donation. GoFundMe itself lives on tips. */
export const feeOf = (cents: Cents): Cents =>
  cents > 0 ? Math.min(cents, Math.round(cents * 0.029) + 30) : 0;

/** What has left for the bank or is on its way. */
export const sentCents = ({ transfers }: Pick<MyCampaign, 'transfers'>): Cents =>
  transfers.filter(({ status }) => status !== 'returned').reduce((sum, { cents }) => sum + cents, 0);

/** What the organiser could have sent to the bank now. */
export const balanceCents = (campaign: Pick<MyCampaign, 'raisedCents' | 'feeCents' | 'transfers'>): Cents =>
  Math.max(0, campaign.raisedCents - campaign.feeCents - sentCents(campaign));

/** Suggested amounts grow with the goal, like on the real page. */
export function suggestedAmounts(goalCents: Cents): { amounts: Cents[]; suggested: Cents } {
  if (goalCents >= 25_000_00)
    return { amounts: [100_00, 200_00, 300_00, 500_00, 750_00, 1_000_00], suggested: 300_00 };
  if (goalCents >= 5_000_00)
    return { amounts: [50_00, 100_00, 150_00, 200_00, 300_00, 500_00], suggested: 150_00 };
  return { amounts: [25_00, 50_00, 75_00, 100_00, 150_00, 250_00], suggested: 75_00 };
}
