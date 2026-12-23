import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { buyCredits, setCard } from '../../engine/endpoints/wallet';
import { btnDark, line, Modal, Notice } from '../kit';
import type { PaySource } from '@/contracts/money';

const AMOUNTS = [500, 1000, 2500, 10_000];

/** Two ways to pay for what computes: credits in advance, or a card that is taken for what was used. */
export function PayModal({
  username,
  open,
  onClose,
  onDone
}: {
  username: string;
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [cents, setCents] = useState<number | null>(1000);
  const [problem, setProblem] = useState<string | null>(null);
  const pay = (): void => {
    if (!source) return;
    if (cents === null) setCard(username, source);
    else {
      const done = buyCredits(username, cents, source);
      if (!done.ok) return setProblem(done.error);
    }
    toast(cents === null ? 'Payment method saved' : `${usd(cents)} of credits added`);
    setProblem(null);
    onClose();
    onDone?.();
  };
  const tile = (on: boolean): string =>
    cn(
      'cursor-pointer rounded-lg border px-3 py-2 text-center text-sm',
      on ? 'border-blue-500 bg-blue-50 font-semibold dark:bg-blue-950/50' : [line, 'hover:shadow-inner']
    );
  return (
    <Modal open={open} onClose={onClose} title='Add credits'>
      <p className='mb-4 text-sm text-gray-500'>
        Credits pay for Inference Providers and Inference Endpoints. They do not expire.
      </p>
      <div className='mb-2 grid grid-cols-4 gap-2'>
        {AMOUNTS.map((amount) => (
          <button
            key={amount}
            type='button'
            aria-pressed={cents === amount}
            className={tile(cents === amount)}
            onClick={() => setCents(amount)}
          >
            {usd(amount).replace('.00', '')}
          </button>
        ))}
      </div>
      <button
        type='button'
        aria-pressed={cents === null}
        className={cn(tile(cents === null), 'mb-5 w-full')}
        onClick={() => setCents(null)}
      >
        Pay as you go: charge my card for what I use
      </button>
      <PayWith value={source} onChange={setSource} autoSelect />
      {problem && (
        <Notice tone='red' className='mt-3'>
          {problem}
        </Notice>
      )}
      <button type='button' disabled={!source} className={cn(btnDark, 'mt-5 h-10 w-full')} onClick={pay}>
        {cents === null ? 'Save payment method' : `Pay ${usd(cents)}`}
      </button>
    </Modal>
  );
}
