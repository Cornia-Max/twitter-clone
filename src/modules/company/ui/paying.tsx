import { useContext, useState } from 'react';
import cn from 'clsx';
import { listPaymentSources, PayWith, sameSource } from '@/ui/pay-with';
import { usd } from '@/world/money';
import { LINE, LookContext, QUIET } from './look';
import { Primary } from './parts';
import type { PaySource } from '@/contracts/money';

/** How to pay, and the button that does it. */
export function Paying({
  total,
  busy,
  label,
  danger,
  disabled,
  onPay
}: {
  total: number;
  busy: boolean;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onPay: (source: PaySource) => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [trouble, setTrouble] = useState('');
  const look = useContext(LookContext);
  return (
    <div style={look}>
      <PayWith
        value={source}
        onChange={(next) => (setTrouble(''), setSource(next))}
        variant='select'
        autoSelect
        label='Pay with'
        className={cn('mt-4 border-y', LINE)}
        appearance={{
          row: 'min-h-15 py-2.5',
          list: 'divide-y divide-[#dfe2e8] dark:divide-[#2d3139]',
          radio: 'size-5 shrink-0 accent-(--go)',
          title: 'text-[16px] font-medium',
          detail: cn('text-[14px]', QUIET),
          add: 'flex w-full items-center gap-3 py-4 text-left text-[15px] font-semibold text-(--co-text)'
        }}
      />
      {trouble && (
        <p role='alert' className='mt-3 text-[14px] leading-5 text-[#b3261e] dark:text-[#ffb4ab]'>
          {trouble}
        </p>
      )}
      <Primary
        className={cn('mt-5 w-full', danger && 'bg-[#b3261e]! text-white!')}
        disabled={busy || disabled}
        onClick={() => {
          const paying = listPaymentSources().find((s) => sameSource(s.source, source));
          if (!source) return setTrouble('Choose how to pay.');
          if (paying && paying.availableCents < total)
            return setTrouble(
              `${paying.title} has ${usd(Math.max(0, paying.availableCents))}, and this costs ${usd(total)}.`
            );
          onPay(source);
        }}
      >
        {busy ? 'One moment' : label}
      </Primary>
    </div>
  );
}
