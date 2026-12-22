import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { usd } from '@/world/money';
import { NetworkMark } from './card-mark';
import { Badge } from './controls';
import type { Cents, Ms } from '@/contracts/common';
import type {
  CardFacts,
  Dispute,
  Invoice,
  Payment,
  Payout,
  Price,
  SubscriptionRow
} from '../../engine/types';
import type { Tone } from './controls';
import { isOverdue } from '../../engine/invoices';

const clean = (text: string): string => text.replace(/\u202f/g, ' ');
const thisYear = (at: Ms): boolean => new Date(at).getFullYear() === new Date(clock.now()).getFullYear();
export const day = (at: Ms, year = !thisYear(at)): string =>
  new Date(at).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year && { year: 'numeric' })
  });
export const time = (at: Ms): string =>
  clean(new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));
export const seconds = (at: Ms): string =>
  clean(new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' }));
export const dayTime = (at: Ms): string => `${day(at)}, ${time(at)}`;
/** Payout dates are calendar days in UTC, not moments. */
export const utcDay = (at: Ms): string =>
  new Date(at).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  });

export const Money = ({
  cents,
  muted,
  className
}: {
  cents: Cents;
  muted?: boolean;
  className?: string;
}): React.JSX.Element => (
  <span className={cn('whitespace-nowrap tabular-nums', className)}>
    <span className={cn('font-semibold', muted ? 'text-[#818da0]' : 'text-[#353a44]')}>{usd(cents)}</span>
    <span className='ml-1.5 text-[#818da0]'>USD</span>
  </span>
);

const EVERY: Partial<Record<Price['interval'], string>> = {
  day: 'day',
  week: 'week',
  month: 'month',
  year: 'year'
};
export function priceLabel(
  price: Pick<Price, 'amountCents' | 'interval' | 'intervalCount' | 'amountDecimal'>
): string {
  const amount = price.amountDecimal
    ? `$${(Number(price.amountDecimal) / 100).toLocaleString('en-US', { maximumFractionDigits: 12 })}`
    : usd(price.amountCents);
  if (price.interval === 'one_time') return amount;
  if (price.interval === 'metered') return `${amount} per unit / month`;
  const word = EVERY[price.interval];
  return price.intervalCount > 1 ? `${amount} every ${price.intervalCount} ${word}s` : `${amount} / ${word}`;
}

export const CardLabel = ({ card, plain }: { card?: CardFacts; plain?: boolean }): React.JSX.Element =>
  card ? (
    <span className='inline-flex items-center gap-1.5 whitespace-nowrap'>
      <NetworkMark brand={card.brand} />
      <span className={cn(!plain && 'tracking-wide')}>•••• {card.last4}</span>
    </span>
  ) : (
    <span className='text-[#c0c8d2]'>—</span>
  );

export const Dash = (): React.JSX.Element => <span className='text-[#c0c8d2]'>—</span>;

export function paymentState(p: Payment): { label: string; tone: Tone } {
  if (p.disputeId) return { label: 'Disputed', tone: 'red' };
  if (p.refundedCents && p.refundedCents >= p.amountCents) return { label: 'Refunded', tone: 'grey' };
  if (p.refundedCents) return { label: 'Partial refund', tone: 'blue' };
  return {
    succeeded: { label: 'Succeeded', tone: 'green' as Tone },
    failed: { label: 'Failed', tone: 'red' as Tone },
    blocked: { label: 'Blocked', tone: 'red' as Tone },
    incomplete: { label: 'Incomplete', tone: 'grey' as Tone },
    requires_confirmation: { label: 'Incomplete', tone: 'grey' as Tone },
    requires_capture: { label: 'Uncaptured', tone: 'blue' as Tone },
    canceled: { label: 'Canceled', tone: 'grey' as Tone }
  }[p.status];
}
export const PaymentBadge = ({ payment }: { payment: Payment }): React.JSX.Element => {
  const { label, tone } = paymentState(payment);
  return <Badge tone={tone}>{label}</Badge>;
};

export function invoiceState(i: Invoice): { label: string; tone: Tone } {
  if (i.status === 'open')
    return isOverdue(i) ? { label: 'Past due', tone: 'red' } : { label: 'Open', tone: 'blue' };
  return {
    draft: { label: 'Draft', tone: 'grey' as Tone },
    paid: { label: 'Paid', tone: 'green' as Tone },
    void: { label: 'Void', tone: 'grey' as Tone },
    uncollectible: { label: 'Uncollectible', tone: 'amber' as Tone }
  }[i.status];
}
export const InvoiceBadge = ({ invoice }: { invoice: Invoice }): React.JSX.Element => {
  const { label, tone } = invoiceState(invoice);
  return <Badge tone={tone}>{label}</Badge>;
};

export const SubscriptionBadge = ({ row }: { row: SubscriptionRow }): React.JSX.Element =>
  row.status === 'active' && row.cancelAtPeriodEnd ? (
    <Badge>Cancels {day(row.periodEnd)}</Badge>
  ) : (
    <Badge
      tone={
        { active: 'green', trialing: 'blue', past_due: 'amber', canceled: 'grey', incomplete: 'grey' }[
          row.status
        ] as Tone
      }
    >
      {
        {
          active: 'Active',
          trialing: 'Trialing',
          past_due: 'Past due',
          canceled: 'Canceled',
          incomplete: 'Incomplete'
        }[row.status]
      }
    </Badge>
  );

export const PayoutBadge = ({ payout }: { payout: Payout }): React.JSX.Element => (
  <Badge tone={{ in_transit: 'blue', paid: 'green', failed: 'red', canceled: 'grey' }[payout.status] as Tone}>
    {{ in_transit: 'In transit', paid: 'Paid', failed: 'Failed', canceled: 'Canceled' }[payout.status]}
  </Badge>
);

export const DisputeBadge = ({ dispute }: { dispute: Dispute }): React.JSX.Element => (
  <Badge
    tone={{ needs_response: 'red', under_review: 'blue', won: 'green', lost: 'grey' }[dispute.status] as Tone}
  >
    {
      { needs_response: 'Needs response', under_review: 'Under review', won: 'Won', lost: 'Lost' }[
        dispute.status
      ]
    }
  </Badge>
);

/** '12', '12.5' or '1,200.00' as cents; null when it is not an amount. */
export function parseAmount(text: string): Cents | null {
  const clean = text.replace(/[$,\s]/g, '');
  if (!/^\d{0,9}(\.\d{0,2})?$/.test(clean) || !/\d/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}
