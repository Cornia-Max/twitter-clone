import cn from 'clsx';
import { stripe } from '../../engine/state';
import { Field, Input, RING, Select } from '../kit/controls';
import { parseAmount } from '../kit/format';
import { A } from '../kit/nav';
import type { PriceInput } from '../../engine/catalog';

export interface PriceDraft {
  recurring: boolean;
  amount: string;
  interval: 'day' | 'week' | 'month' | 'year' | 'metered';
  meterId: string;
  trial: string;
  nickname: string;
}
export const newPriceDraft = (): PriceDraft => ({
  recurring: true,
  amount: '',
  interval: 'month',
  meterId: '',
  trial: '',
  nickname: ''
});

/** null while something is missing. Usage prices may be fractions of a cent. */
export function priceOf(d: PriceDraft): PriceInput | null {
  const common = { nickname: d.nickname.trim() || undefined };
  if (d.recurring && d.interval === 'metered') {
    const units = Number(d.amount.replace(/[$,\s]/g, ''));
    if (!d.meterId || !(units > 0)) return null;
    const cents = units * 100;
    return {
      ...common,
      amountCents: Math.round(cents),
      amountDecimal: String(Number(cents.toFixed(10))),
      interval: 'metered',
      meterId: d.meterId
    };
  }
  const cents = parseAmount(d.amount);
  if (cents === null || (cents > 0 && cents < 50) || cents > 99_999_999) return null;
  return d.recurring
    ? {
        ...common,
        amountCents: cents,
        interval: d.interval,
        trialDays: Number(d.trial) > 0 ? Math.min(730, Math.floor(Number(d.trial))) : undefined
      }
    : { ...common, amountCents: cents, interval: 'one_time' };
}

export function PriceFields({
  live,
  draft,
  onChange
}: {
  live: boolean;
  draft: PriceDraft;
  onChange: (draft: PriceDraft) => void;
}): React.JSX.Element {
  const { meters } = stripe.use((s) => ({ meters: s.meters }));
  const mine = Object.values(meters).filter((m) => m.live === live && m.active);
  const set = (patch: Partial<PriceDraft>): void => onChange({ ...draft, ...patch });
  const metered = draft.recurring && draft.interval === 'metered';
  const cents = parseAmount(draft.amount);
  return (
    <div className='space-y-4'>
      <div className='grid grid-cols-2 gap-2'>
        {[true, false].map((recurring) => (
          <button
            key={String(recurring)}
            type='button'
            aria-pressed={draft.recurring === recurring}
            onClick={() => set({ recurring })}
            className={cn(
              'h-9 rounded-md text-[14px] font-semibold',
              RING,
              draft.recurring === recurring
                ? 'text-[#533afd] shadow-[0_0_0_2px_#675dff]'
                : 'text-[#596171] shadow-[0_0_0_1px_#d8dee4] hover:bg-[#f5f6f8]'
            )}
          >
            {recurring ? 'Recurring' : 'One-off'}
          </button>
        ))}
      </div>
      <Field
        label={metered ? 'Price per unit' : 'Amount'}
        error={!metered && cents !== null && cents > 0 && cents < 50 ? 'Must be at least $0.50.' : undefined}
      >
        <Input
          inputMode='decimal'
          prefix='$'
          suffix='USD'
          placeholder={metered ? '0.000002' : '0.00'}
          value={draft.amount}
          onChange={(amount) => set({ amount })}
        />
      </Field>
      {draft.recurring && (
        <Field label='Billing period'>
          <Select
            value={draft.interval}
            onChange={(interval) => set({ interval })}
            options={[
              { value: 'day', label: 'Daily' },
              { value: 'week', label: 'Weekly' },
              { value: 'month', label: 'Monthly' },
              { value: 'year', label: 'Yearly' },
              { value: 'metered', label: 'Monthly, usage-based' }
            ]}
          />
        </Field>
      )}
      {metered &&
        (mine.length ? (
          <Field label='Meter'>
            <Select
              value={draft.meterId}
              onChange={(meterId) => set({ meterId })}
              options={[
                { value: '', label: 'Select a meter' },
                ...mine.map((m) => ({ value: m.id, label: m.name }))
              ]}
            />
          </Field>
        ) : (
          <p className='text-[13px] text-[#6a7383]'>
            Usage-based prices need a meter. <A to='/meters?create=1'>Create a meter</A>
          </p>
        ))}
      {draft.recurring && !metered && (
        <Field label='Free trial' optional>
          <Input
            inputMode='numeric'
            suffix='days'
            value={draft.trial}
            onChange={(v) => /^\d{0,3}$/.test(v) && set({ trial: v })}
          />
        </Field>
      )}
    </div>
  );
}
