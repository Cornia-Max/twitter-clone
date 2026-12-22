import { useState } from 'react';
import { openSheet } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { PayWith } from '@/ui/pay-with';
import { usd } from '@/world/money';
import type { PaySource } from '@/contracts/money';

function Sheet({
  to,
  cents,
  close
}: {
  to: string;
  cents: number;
  close: (source?: PaySource) => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  return (
    <div className='w-full p-5 font-google text-[15px]'>
      <div className='mb-4 flex items-center gap-1.5 text-[18px] font-medium'>
        <BrandLogo brand='google' size={18} /> Pay
      </div>
      <div className='mb-4 flex justify-between border-b border-black/10 pb-4 dark:border-white/15'>
        <span>{to}</span>
        <span className='font-medium tabular-nums'>{usd(cents)}</span>
      </div>
      <PayWith value={source} onChange={setSource} allowAccounts={false} autoSelect />
      <button
        type='button'
        disabled={!source}
        onClick={() => close(source!)}
        className='mt-5 h-12 w-full rounded-full bg-[#0b57d0] text-[15px] font-medium text-white disabled:opacity-40'
      >
        Pay
      </button>
    </div>
  );
}

/** Google Pay: a card from the phone's wallet, without typing it. */
export const payWithGoogle = (to: string, cents: number): Promise<PaySource | undefined> =>
  openSheet<PaySource>((close) => <Sheet to={to} cents={cents} close={close} />);
