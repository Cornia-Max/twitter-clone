import { useEffect, useId, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Landmark, Plus } from 'lucide-react';
import { openApp } from '@/os/api';
import { BrandLogo } from './brand-logo';
import { getBrand } from './brands';
import { CardForm } from './card-form';
import { CardNetworkIcon } from './card-network';
import { sameSource, usePaymentSources } from './payment-sources';
import type { PaySource } from '@/contracts/money';
import type { CardFormProps } from './card-form';
import type { PaymentSource } from './payment-sources';

export { CardForm } from './card-form';
export { CardNetworkIcon } from './card-network';
export { describeSource, listPaymentSources, sameSource, usePaymentSources } from './payment-sources';
export type { CardFormAppearance, CardFormHandle, CardFormProps } from './card-form';
export type { PaymentSource } from './payment-sources';

export interface PayWithAppearance {
  list?: string;
  row?: string;
  rowSelected?: string;
  radio?: string;
  title?: string;
  detail?: string;
  add?: string;
}

export interface PayWithProps {
  value: PaySource | null;
  /** Null while the details of another card are being typed in: nothing can be paid with it yet. */
  onChange: (source: PaySource | null) => void;
  /** Bank accounts and wallet balances as well as cards. On by default. */
  allowAccounts?: boolean;
  /** `list` radio rows; `select` one row that opens the list (settings pages, compact checkouts). */
  variant?: 'list' | 'select';
  /** Chooses the first usable method when nothing is chosen yet. */
  autoSelect?: boolean;
  showBalance?: boolean;
  /** Offer typing in card details. On by default. */
  allowNew?: boolean;
  label?: string;
  disabled?: boolean;
  appearance?: PayWithAppearance;
  /** Passed to the card form behind "Add a card". */
  cardForm?: Partial<Omit<CardFormProps, 'onCard'>>;
  className?: string;
}

/** The mark of a payment method: card network, bank, or a plain bank icon. */
export function SourceIcon({
  source,
  width = 34
}: {
  source: PaymentSource;
  width?: number;
}): React.JSX.Element {
  if (source.card) return <CardNetworkIcon network={source.card.network} width={width} />;
  return getBrand(source.account.institution) ? (
    <span className='grid shrink-0 place-items-center' style={{ width }}>
      <BrandLogo brand={source.account.institution} size={Math.round(width * 0.66)} />
    </span>
  ) : (
    <span className='grid shrink-0 place-items-center opacity-70' style={{ width }}>
      <Landmark size={Math.round(width * 0.6)} />
    </span>
  );
}

function whyNothing(sources: PaymentSource[], accounts: boolean): string {
  if (!sources.length) return `You have no cards${accounts ? ' or bank accounts' : ''} yet.`;
  if (sources.every(({ disabled }) => disabled === 'Locked')) return 'Your cards are locked.';
  return 'None of these can be used right now.';
}

/** Choose a payment method: the player's cards and accounts, or details typed in from a card. */
export function PayWith({
  value,
  onChange,
  allowAccounts = true,
  variant = 'list',
  autoSelect,
  showBalance = true,
  allowNew = true,
  label = 'Payment method',
  disabled,
  appearance = {},
  cardForm,
  className
}: PayWithProps): React.JSX.Element {
  const sources = usePaymentSources({ accounts: allowAccounts });
  const [adding, setAdding] = useState(false);
  const before = useRef<PaySource>(null);
  const [expanded, setExpanded] = useState(false);
  const group = useId();
  const selected = sources.find((source) => sameSource(source.source, value));
  const first = sources.find((source) => !source.disabled);
  const firstKey = first?.key;

  useEffect(() => {
    if (autoSelect && !adding && !value && first) onChange(first.source);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a first method appears
  }, [autoSelect, firstKey, value === null, adding]);

  const typeIn = (): void => {
    before.current = value;
    setAdding(true);
    if (value) onChange(null);
  };
  const cancel = (): void => {
    setAdding(false);
    if (before.current) onChange(before.current);
  };

  const pick = (source: PaySource): void => {
    onChange(source);
    setExpanded(false);
    setAdding(false);
  };

  const text = (source: PaymentSource): React.JSX.Element => (
    <span className='min-w-0 flex-1'>
      <span className={cn('block truncate', appearance.title ?? 'text-[15px] font-medium')}>
        {source.title}
      </span>
      <span className={cn('block truncate', appearance.detail ?? 'text-[13px] opacity-65')}>
        {[source.detail, source.disabled ?? (showBalance && source.balanceHint)].filter(Boolean).join(' · ')}
      </span>
    </span>
  );

  const list = (
    <div
      role='radiogroup'
      aria-label={label}
      className={
        appearance.list ??
        'divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 dark:divide-neutral-700 dark:border-neutral-700'
      }
    >
      {sources.map((source) => {
        const active = !adding && source === selected;
        return (
          <label
            key={source.key}
            className={cn(
              'flex items-center gap-3',
              appearance.row ?? 'px-3 py-2.5 has-focus-visible:bg-current/6',
              active && appearance.rowSelected,
              source.disabled || disabled ? 'opacity-50' : 'cursor-pointer'
            )}
          >
            <input
              type='radio'
              name={group}
              checked={active}
              disabled={disabled || Boolean(source.disabled)}
              onChange={() => pick(source.source)}
              onClick={() => active && setExpanded(false)}
              className={appearance.radio ?? 'size-4 shrink-0 accent-blue-600'}
            />
            <SourceIcon source={source} />
            {text(source)}
          </label>
        );
      })}
      {allowNew && !adding && sources.length > 0 && (
        <button
          type='button'
          disabled={disabled}
          className={
            appearance.add ??
            'flex w-full items-center gap-3 px-3 py-3 text-left text-[15px] font-medium text-blue-600 hover:bg-current/5 dark:text-blue-400'
          }
          onClick={typeIn}
        >
          <Plus size={18} aria-hidden /> Add a card
        </button>
      )}
      {!first && !adding && (
        <div className='px-3 py-3 text-sm'>
          <p className='opacity-75'>{whyNothing(sources, allowAccounts)}</p>
          <button
            type='button'
            className='mt-1 font-medium text-blue-600 dark:text-blue-400'
            onClick={() => openApp('bank')}
          >
            {sources.length ? 'Go to your bank' : 'Open a bank account'}
          </button>
        </div>
      )}
      {adding && (
        <div className='p-3'>
          <CardForm
            submitLabel='Use this card'
            {...cardForm}
            autoFocus
            onCard={(card) => pick({ cardId: card.id })}
          />
          <button type='button' className='mt-2 w-full py-2 text-sm opacity-75' onClick={cancel}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );

  if (variant === 'list') return <div className={className}>{list}</div>;
  return (
    <div className={className}>
      {!expanded ? (
        <button
          type='button'
          disabled={disabled}
          aria-expanded={false}
          aria-label={selected ? `${label}: ${selected.title}. Change` : label}
          className={cn(
            'flex w-full items-center gap-3 text-left',
            appearance.row ?? 'rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-600'
          )}
          onClick={() => setExpanded(true)}
        >
          {selected ? (
            <>
              <SourceIcon source={selected} />
              {text(selected)}
            </>
          ) : (
            <span className='flex-1 py-1.5 text-[15px] opacity-70'>Choose a payment method</span>
          )}
          <ChevronDown size={18} className='shrink-0 opacity-60' aria-hidden />
        </button>
      ) : (
        list
      )}
    </div>
  );
}
