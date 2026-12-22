import { useState } from 'react';
import { ArrowLeft, Check, Lock } from 'lucide-react';
import { service } from '@/kernel/services';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { PayWith } from '@/ui/pay-with';
import { Spinner } from '@/ui/spinner';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { me, SERVICE, team } from '../../engine/account';
import type { Cents } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Stripe's hosted payment page: the order on the left, the payment on the right. */
export function Checkout({
  amountCents,
  onClose,
  onPaid
}: {
  amountCents: Cents;
  onClose: () => void;
  onPaid: () => void;
}): React.JSX.Element {
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [state, setState] = useState<'open' | 'busy' | 'paid'>('open');
  const [error, setError] = useState<string | null>(null);
  const credits = (amountCents / 100).toLocaleString('en-US');

  const pay = async (): Promise<void> => {
    if (!source) return setError('Choose a card or add one.');
    setError(null);
    setState('busy');
    await wait(1200);
    const result = service('cloud').topUp(amountCents, source, SERVICE);
    if (!result.ok) {
      setState('open');
      return setError(result.message);
    }
    setState('paid');
    await wait(1100);
    onPaid();
  };

  return (
    <Dialog
      open
      fullScreenOnNarrow
      dismissable={state === 'open'}
      onClose={onClose}
      label='Checkout'
      backdropClassName='bg-black/70'
      className='light @container w-full max-w-[860px]! overflow-y-auto bg-white font-sans text-[#1a1a1a] @2xl:rounded-xl'
    >
      <div className='grid min-h-full grid-cols-1 content-start @2xl:grid-cols-2 @2xl:content-stretch'>
        <section className='bg-[#0a0d1a] p-6 text-white @2xl:p-10'>
          <button
            type='button'
            disabled={state !== 'open'}
            onClick={onClose}
            className='flex cursor-pointer items-center gap-2.5 text-sm text-white/80 outline-none hover:text-white focus-visible:underline'
          >
            <ArrowLeft size={16} />
            <BrandLogo brand='spheron' size={26} />
            Spheron AI
          </button>
          <p className='mt-7 text-[15px] text-white/70 @2xl:mt-10'>Spheron credits</p>
          <p className='mt-1 text-[34px] leading-tight font-semibold tabular-nums'>{usd(amountCents)}</p>
          <dl className='mt-7 grid gap-3 text-sm @2xl:mt-10'>
            <div className='flex justify-between gap-4'>
              <dt>
                {credits} credits
                <span className='block text-xs text-white/60'>For team {team.get().name}</span>
              </dt>
              <dd className='tabular-nums'>{usd(amountCents)}</dd>
            </div>
            <div className='flex justify-between border-t border-white/15 pt-3 font-medium'>
              <dt>Total due</dt>
              <dd className='tabular-nums'>{usd(amountCents)}</dd>
            </div>
          </dl>
        </section>
        <section className='flex flex-col p-6 @2xl:p-10'>
          <h2 className='text-lg font-semibold'>Payment</h2>
          <p className='mt-1 mb-4 text-sm text-[#5f6470]'>{me()?.email}</p>
          <PayWith
            autoSelect
            value={source}
            allowAccounts={false}
            onChange={(next) => {
              setSource(next);
              setError(null);
            }}
            cardForm={{ layout: 'joined', title: 'Card information', showName: true, showZip: true }}
          />
          {error && (
            <p role='alert' className='mt-4 rounded-md bg-[#fdecec] px-3 py-2.5 text-sm text-[#b3261e]'>
              {error}
            </p>
          )}
          <button
            type='button'
            disabled={state !== 'open'}
            onClick={() => void pay()}
            className={`mt-6 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-md text-[15px] font-semibold text-white outline-none focus-visible:ring-4 focus-visible:ring-[#2458f6]/40 disabled:cursor-default ${state === 'paid' ? 'bg-[#228403]' : 'bg-[#2458f6] hover:bg-[#1c48d0]'}`}
          >
            {state === 'busy' ? (
              <>
                <Spinner size={16} /> Processing
              </>
            ) : state === 'paid' ? (
              <Check aria-label='Paid' size={20} />
            ) : (
              <>
                <Lock aria-hidden size={14} /> Pay {usd(amountCents)}
              </>
            )}
          </button>
          <p className='mt-4 text-xs leading-5 text-[#5f6470]'>
            Spheron saves this card for automatic top-ups. It is charged by itself only while auto top-up is
            on.
          </p>
          <p className='mt-6 flex items-center justify-center gap-1.5 text-xs text-[#5f6470]'>
            Powered by <BrandLogo brand='stripe' size={15} />
            <span className='font-semibold'>Stripe</span>
          </p>
        </section>
      </div>
    </Dialog>
  );
}
